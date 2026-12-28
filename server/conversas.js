import { lerConfig } from './banco.js';
import { chaveTelefone, variantesTelefone } from './regras.js';

const DIA = 864e5;
const PADRAO = { avisar: true };
const FIGURAS = { foto: 'Foto', video: 'Vídeo', audio: 'Áudio', documento: 'Documento', figurinha: 'Figurinha', local: 'Localização', contato: 'Contato' };

export const configConversas = db => ({ ...PADRAO, ...lerConfig(db, 'conversas') });

/**
 * O que os clientes respondem no WhatsApp. Só guarda conversas de quem já passou pela loja (ticket, agenda
 * ou mensagem enviada pelo app): o resto do WhatsApp fica só no celular.
 */
export function criarConversas({ db, contatos, wa, aoMudar, aoAvisarFora = () => {}, graca = 1500 }) {
  let novas = [], abrir = null, espera = null;

  /** O telefone do jeito que está no cadastro, ou null se não é cliente. */
  function conhecido(tel) {
    const [a, b] = variantesTelefone(tel);
    for (const tabela of ['tickets', 'agendamentos', 'envios', 'clientes']) {
      const l = db.prepare(`SELECT telefone FROM ${tabela} WHERE telefone IN (?, ?) ORDER BY id DESC LIMIT 1`).get(a, b);
      if (l) return l.telefone;
    }
    return null;
  }
  const nomes = tel => {
    const [a, b] = variantesTelefone(tel), salvo = contatos.nome(tel);
    return { salvo, cliente: db.prepare('SELECT nome FROM tickets WHERE telefone IN (?, ?) ORDER BY id DESC LIMIT 1').get(a, b)?.nome ?? db.prepare('SELECT nome FROM clientes WHERE telefone IN (?, ?) ORDER BY id DESC LIMIT 1').get(a, b)?.nome ?? '' };
  };
  const linha = chave => db.prepare('SELECT * FROM conversas WHERE chave = ?').get(chave);

  function programarAviso() {
    clearTimeout(espera);
    espera = setTimeout(() => {
      if (!novas.length) return;
      const u = novas.at(-1), n = novas.length;
      novas = [];
      aoAvisarFora(u.titulo, u.texto + (n > 1 ? `\ne mais ${n - 1}` : ''));
    }, graca);
    espera.unref?.();
  }

  return {
    receber({ telefone, texto, tipo = 'texto', waId, jid, minha = false, em = Date.now() }) {
      const chave = chaveTelefone(telefone);
      if (!minha && tipo === 'texto' && /^\s*sair\s*[.!]*\s*$/i.test(texto)) db.prepare('INSERT OR IGNORE INTO sem_promocao VALUES (?, ?)').run(chave, Date.now());
      const tel = conhecido(telefone);
      em = Math.min(em, Date.now());
      if (!tel || em < Date.now() - 7 * DIA) return;
      if (minha && db.prepare('SELECT 1 FROM envios WHERE wa_id = ?').get(waId)) return;
      const corpo = String(texto ?? '').slice(0, 4000);
      const previa = (tipo === 'texto' ? corpo : [FIGURAS[tipo], corpo].filter(Boolean).join(': ')).slice(0, 200);
      db.exec('BEGIN');
      try {
        // O WhatsApp pode entregar a mesma mensagem duas vezes.
        if (!db.prepare('INSERT OR IGNORE INTO mensagens (chave, wa_id, jid, minha, tipo, texto, criado_em, lida) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(chave, waId, jid ?? '', minha ? 1 : 0, tipo, corpo, em, minha ? 1 : 0).changes) { db.exec('ROLLBACK'); return; }
        db.prepare(`INSERT INTO conversas (chave, telefone, ultima_em, previa, nao_lidas) VALUES (?1, ?2, ?3, ?4, ?5)
          ON CONFLICT (chave) DO UPDATE SET telefone = ?2, previa = CASE WHEN ?3 >= ultima_em THEN ?4 ELSE previa END, ultima_em = max(ultima_em, ?3),
          nao_lidas = CASE WHEN ?5 THEN nao_lidas + 1 ELSE 0 END`)
          .run(chave, tel, em, minha ? 'Você: ' + previa : previa, minha ? 0 : 1);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      if (!minha && configConversas(db).avisar) {
        const n = nomes(tel);
        novas.push({ telefone: tel, titulo: `${n.salvo || n.cliente || '+' + tel} mandou mensagem`, texto: previa });
        novas = novas.slice(-20);
        programarAviso();
      }
      aoMudar();
    },

    lista: () => db.prepare('SELECT * FROM conversas ORDER BY ultima_em DESC LIMIT 200').all().map(c => { const n = nomes(c.telefone); return { ...c, nome: n.salvo || n.cliente }; }),
    naoLidas: () => db.prepare('SELECT count(*) n FROM conversas WHERE nao_lidas > 0').get().n,
    novasDe: telefone => linha(chaveTelefone(telefone))?.nao_lidas ?? 0,
    ver(telefone) {
      const chave = chaveTelefone(telefone), l = linha(chave), tel = l?.telefone ?? conhecido(telefone) ?? String(telefone), [a, b] = variantesTelefone(tel);
      return {
        chave, telefone: tel, ...nomes(tel), nao_lidas: l?.nao_lidas ?? 0,
        tickets: db.prepare('SELECT id, modelo, status, previsao FROM tickets WHERE telefone IN (?, ?) ORDER BY status = \'entregue\', id DESC LIMIT 20').all(a, b),
        mensagens: db.prepare(`SELECT * FROM (
          SELECT 'e' || id AS k, id, 1 AS minha, tipo, texto, status, erro, coalesce(enviado_em, criado_em) AS em FROM envios WHERE telefone IN (?1, ?2) AND status != 'cancelado'
          UNION ALL SELECT 'm' || id, id, minha, tipo, texto, '', '', criado_em FROM mensagens WHERE chave = ?3 AND (NOT minha OR wa_id NOT IN (SELECT wa_id FROM envios WHERE wa_id IS NOT NULL))
        ) ORDER BY em DESC, minha DESC, id DESC LIMIT 200`).all(a, b, chave).reverse(),
      };
    },
    /** Leu no app: marca aqui e no WhatsApp. */
    lida(telefone) {
      const chave = chaveTelefone(telefone);
      const chaves = db.prepare('SELECT wa_id, jid FROM mensagens WHERE chave = ? AND lida = 0 ORDER BY id DESC LIMIT 100').all(chave);
      novas = novas.filter(n => chaveTelefone(n.telefone) !== chave);
      if (!chaves.length && !linha(chave)?.nao_lidas) return;
      db.prepare('UPDATE mensagens SET lida = 1 WHERE chave = ? AND lida = 0').run(chave);
      db.prepare('UPDATE conversas SET nao_lidas = 0 WHERE chave = ?').run(chave);
      if (wa.conectado()) wa.marcarLidas(chaves.filter(m => m.jid).map(m => ({ remoteJid: m.jid, id: m.wa_id, fromMe: false })))?.catch(() => {});
      aoMudar();
    },
    /** O técnico escreveu: a conversa sobe na lista. */
    escreveu(telefone, texto) {
      db.prepare(`INSERT INTO conversas (chave, telefone, ultima_em, previa) VALUES (?1, ?2, ?3, ?4)
        ON CONFLICT (chave) DO UPDATE SET ultima_em = ?3, previa = ?4, nao_lidas = 0`).run(chaveTelefone(telefone), telefone, Date.now(), ('Você: ' + texto).slice(0, 200));
      aoMudar();
    },
    /** Avisos ainda não mostrados. Quem mostra confirma, senão aparece o aviso de fora. */
    novas: () => ({ novas, abrir }),
    mostradas() { const pegas = novas; clearTimeout(espera); novas = []; abrir = null; return pegas; },
    /** Clicou em Abrir no aviso de fora: a janela vai direto para a conversa mais recente. */
    pedirAbertura() { abrir = db.prepare('SELECT telefone FROM conversas WHERE nao_lidas > 0 ORDER BY ultima_em DESC LIMIT 1').get()?.telefone ?? null; aoMudar(); },
    encerrar() { clearTimeout(espera); },
  };
}
