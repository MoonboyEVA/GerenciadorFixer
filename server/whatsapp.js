import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Erro } from './erro.js';

const nada = () => {};
// Códigos de encerramento do WhatsApp (DisconnectReason do Baileys).
const DESCONECTADO = 401, RECUSADO = 403, SUBSTITUIDO = 440, REINICIAR = 515;
const TIPOS = { imageMessage: 'foto', videoMessage: 'video', ptvMessage: 'video', audioMessage: 'audio', documentMessage: 'documento', stickerMessage: 'figurinha', locationMessage: 'local', liveLocationMessage: 'local', contactMessage: 'contato', contactsArrayMessage: 'contato' };

/** O que interessa de uma mensagem, ou null para avisos internos, reações e edições. */
export function lerMensagem(message) {
  let m = message;
  // Mensagens temporárias e de visualização única vêm embrulhadas.
  for (let i = 0; i < 5; i++) m = (m?.ephemeralMessage ?? m?.viewOnceMessage ?? m?.viewOnceMessageV2 ?? m?.viewOnceMessageV2Extension ?? m?.documentWithCaptionMessage)?.message ?? m;
  const texto = m?.conversation || m?.extendedTextMessage?.text;
  if (texto) return { tipo: 'texto', texto };
  for (const k in TIPOS) if (m?.[k]) return { tipo: TIPOS[k], texto: m[k].caption || m[k].fileName || m[k].displayName || '' };
  return null;
}

const semLog = { level: 'silent', trace: nada, debug: nada, info: nada, warn: nada, error: nada, fatal: nada, child: () => semLog };

/** Conexão com o WhatsApp como aparelho conectado (o mesmo recurso do WhatsApp Web). */
export function criarWhatsApp({ carregar, pasta, contatos, buscarTexto, aoMudar, aoStatus, aoReceber }) {
  const arquivo = join(pasta, 'whatsapp.db');
  let estado = { situacao: 'desconectado', qr: null, numero: null, aviso: '' };
  let sock = null, auth = null, tentativas = 0, timer = null, abrindo = null;
  const meus = new Set(); // enviadas pelo app: o WhatsApp devolve uma cópia delas

  const mudar = novo => { estado = { ...estado, ...novo }; aoMudar(); };

  function soltar() {
    clearTimeout(timer);
    const s = sock, a = auth;
    sock = auth = null;
    try { s?.end(undefined); } catch {}
    try { a?.close(); } catch {}
  }

  function esquecer() {
    soltar();
    for (const f of ['', '-wal', '-shm']) rmSync(arquivo + f, { force: true });
    contatos.limpar();
  }

  function receber(mensagens) {
    for (const m of mensagens) {
      const lido = lerMensagem(m.message);
      if (!lido || !m.key?.id || meus.delete(m.key.id)) continue;
      const telefone = contatos.telefoneDe(m.key.remoteJid) ?? contatos.telefoneDe(m.key.remoteJidAlt);
      if (!telefone) continue;
      // O que acabou de chegar vale a hora deste computador: com o relógio dele torto, a conversa sairia fora de ordem.
      const hora = Number(m.messageTimestamp) * 1000, em = Math.abs(Date.now() - hora) < 10 * 60_000 ? Date.now() : hora;
      // Uma mensagem estranha não pode derrubar as outras.
      try { aoReceber({ ...lido, telefone, waId: m.key.id, jid: m.key.remoteJid, minha: !!m.key.fromMe, em: em > 0 ? em : Date.now() }); } catch (e) { console.error(e); }
    }
  }

  async function abrir() {
    soltar();
    mudar({ situacao: 'conectando', qr: null, aviso: '' });
    // Carregada só aqui: quem não conecta o WhatsApp não gasta memória com a biblioteca.
    const { makeWASocket, useSqliteAuthState } = await carregar('baileys');
    const minhaAuth = auth = await useSqliteAuthState({ dbPath: arquivo, driver: 'node:sqlite' });
    const s = sock = makeWASocket({
      auth: minhaAuth.state,
      logger: semLog,
      browser: ['Fernando Cell', 'Desktop', '1.0.0'],
      syncFullHistory: false,
      markOnlineOnConnect: false, // o celular da loja continua recebendo notificações
      shouldIgnoreJid: jid => /@(g\.us|broadcast|newsletter)$/.test(jid),
      getMessage: async key => {
        const t = key.fromMe && buscarTexto(key.id);
        return t ? { conversation: t } : undefined;
      },
    });
    const valendo = fn => (...a) => { if (s === sock) return fn(...a); };

    s.ev.on('creds.update', valendo(() => minhaAuth.saveCreds()));
    s.ev.on('contacts.upsert', valendo(l => { contatos.salvar(l); aoMudar(); }));
    s.ev.on('contacts.update', valendo(l => contatos.atualizar(l)));
    s.ev.on('lid-mapping.update', valendo(m => contatos.mapear([m])));
    s.ev.on('messaging-history.set', valendo(h => contatos.mapear(h.lidPnMappings ?? [])));
    s.ev.on('messages.upsert', valendo(({ messages }) => receber(messages)));
    s.ev.on('messages.update', valendo(l => {
      for (const { key, update } of l) if (key.fromMe && update.status != null) aoStatus(key.id, update.status);
    }));
    s.ev.on('connection.update', valendo(async ({ connection, qr, lastDisconnect }) => {
      if (qr) {
        const { default: QRCode } = await carregar('qrcode');
        const imagem = await QRCode.toDataURL(qr, { margin: 4, scale: 4 });
        if (s === sock) mudar({ situacao: 'qr', qr: imagem });
      }
      if (connection === 'open') {
        tentativas = 0;
        mudar({ situacao: 'conectado', qr: null, aviso: '', numero: s.user?.id?.split(/[:@]/)[0] ?? null });
      }
      if (connection === 'close') fechou(lastDisconnect?.error?.output?.statusCode, !!minhaAuth.state.creds.me);
    }));
  }

  function fechou(codigo, pareado) {
    const parar = aviso => { soltar(); mudar({ situacao: 'desconectado', qr: null, aviso }); };
    if (codigo === DESCONECTADO) {
      esquecer();
      return mudar({ situacao: 'desconectado', qr: null, numero: null, aviso: 'O WhatsApp foi desconectado pelo celular. Conecte de novo.' });
    }
    if (codigo === SUBSTITUIDO) return parar('Esta conexão foi aberta em outro lugar.');
    if (codigo === RECUSADO) return parar('O WhatsApp recusou a conexão. Confira se o número está com alguma restrição no celular.');
    if (!pareado) { esquecer(); return parar('O QR Code venceu. Gere outro para conectar.'); }
    const espera = codigo === REINICIAR ? 0 : Math.min(60, 2 ** ++tentativas) * 1000;
    soltar();
    mudar({ situacao: 'conectando', qr: null, aviso: tentativas > 1 ? 'Sem conexão. Tentando de novo.' : '' });
    timer = setTimeout(conectar, espera);
  }

  function conectar() {
    clearTimeout(timer);
    abrindo ??= abrir()
      .catch(e => { soltar(); mudar({ situacao: 'desconectado', aviso: 'Não consegui abrir a conexão: ' + e.message }); })
      .finally(() => { abrindo = null; });
    return abrindo;
  }

  return {
    estado: () => ({ ...estado, contatos: contatos.total() }),
    conectado: () => estado.situacao === 'conectado',
    conectar,
    async iniciar() {
      // Quem já clicou em conectar tem prioridade: apagar o arquivo agora derrubaria o QR Code que está na tela.
      const emUso = () => sock || abrindo;
      if (emUso() || !existsSync(arquivo)) return;
      const { useSqliteAuthState } = await carregar('baileys');
      const a = await useSqliteAuthState({ dbPath: arquivo, driver: 'node:sqlite' });
      const pareado = !!a.state.creds.me;
      a.close();
      if (emUso()) return;
      if (pareado) await conectar(); else esquecer();
    },
    async desconectar() {
      try { await sock?.logout(); } catch {}
      esquecer();
      mudar({ situacao: 'desconectado', qr: null, numero: null, aviso: '' });
    },
    async enviar({ telefone, texto, imagem, miniatura }) {
      const s = sock;
      const [achado] = (await s.onWhatsApp(telefone)) ?? [];
      if (!achado?.exists) throw new Error('Este número não tem WhatsApp');
      const { generateMessageIDV2 } = await carregar('baileys');
      const messageId = generateMessageIDV2(s.user?.id);
      meus.add(messageId);
      const r = await s.sendMessage(achado.jid, imagem
        ? { image: Buffer.from(imagem), caption: texto, mimetype: 'image/jpeg', jpegThumbnail: miniatura ? Buffer.from(miniatura).toString('base64') : undefined }
        : { text: texto }, { messageId });
      return r.key.id;
    },
    async marcarLidas(chaves) { if (chaves.length) await sock?.readMessages(chaves); },
    /** Adiciona ou corrige na agenda do WhatsApp, que é a mesma do celular da loja. */
    async salvarContato({ telefone, nome }) {
      const s = sock, [achado] = (await s.onWhatsApp(telefone)) ?? [];
      if (!achado?.exists) throw new Erro(400, 'Este número não tem WhatsApp');
      const jid = /@s\.whatsapp\.net$/.test(achado.jid) ? achado.jid : `${telefone}@s.whatsapp.net`;
      try { await s.addOrEditContact(jid, { fullName: nome, firstName: nome.split(' ')[0], saveOnPrimaryAddressbook: true }); }
      catch (e) { console.error(e); throw new Erro(409, 'O WhatsApp não aceitou agora. Se acabou de conectar, espere uns minutos e tente de novo.'); }
      contatos.salvar([{ id: jid, name: nome }]);
      aoMudar();
    },
    encerrar: soltar,
  };
}
