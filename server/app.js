import { createServer } from 'node:http';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Erro } from './erro.js';
import { APARELHOS, completarFrase, filtrar, SERVICOS } from './aparelhos.js';
import { ultimaConferencia } from './conferencia.js';
import { gravarConfig, lerConfig, lerLoja, lerModelos, textoBusca } from './banco.js';
import { calcularFaturamento } from './faturamento.js';
import { transacao } from './busca.js';
import { criarClientes } from './clientes.js';
import { criarEstoque } from './estoque.js';
import { criarTroca } from './troca.js';
import { criarVendas, FORMAS } from './vendas.js';
import { configConversas } from './conversas.js';
import {
  chaveTelefone, COM_PRAZO, cpfValido, frasePrazo, juntar, lerValor, limpar, mensagemEntrada, mensagemPromo, mensagemPronto, MODELOS_PADRAO, normalizarTelefone,
  preencher, soDigitos, STATUS,
} from './regras.js';

const PUBLICO = fileURLToPath(new URL('../public', import.meta.url));
const SONS = fileURLToPath(new URL('../imagen', import.meta.url));
const RAPIDAS = ['Oi! Já vou verificar e te respondo.', 'Seu aparelho ainda está em análise.', 'Pode mandar uma foto do problema?', 'Preciso da sua aprovação para continuar o conserto. Posso seguir?'];
const TIPOS = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
};

/** Os sons ficam na pasta imagen. O de mensagem se reconhece pelo nome; o do alarme é o outro. */
export const deMensagem = nome => /mensagem|message|notifica|elevenlabs/i.test(nome);
const achar = async serve => { const n = (await readdir(SONS).catch(() => [])).filter(x => /\.(mp3|wav)$/i.test(x) && serve(x)).sort()[0]; return n ? join(SONS, n) : null; };
export const somAlarme = () => achar(n => !deMensagem(n));
export const somMensagem = () => achar(deMensagem);

const MAX_APARELHOS = 10;
const falhar = (msg, status = 400) => { throw new Erro(status, msg); };
const texto = (v, max) => String(v ?? '').trim().slice(0, max);

const embaralhar = (pin, sal = randomBytes(16).toString('hex')) => ({ sal, hash: scryptSync(pin, sal, 32).toString('hex') });
const confere = (pin, { sal, hash }) => timingSafeEqual(Buffer.from(embaralhar(pin, sal).hash, 'hex'), Buffer.from(hash, 'hex'));

export function criarApp({ db, contatos, wa, fila, eventos, anexos, alarmes, modulos, inicio, conversas, pasta, guardiao = { presente: false }, copia }) {
  const sessoes = new Set();
  let mexendo = 0, pausado = false;
  let erros = 0, bloqueadoAte = 0;

  const clientes = criarClientes({ db, falhar, texto, eventos, contatos }), estoque = criarEstoque({ db, falhar, texto, eventos });
  const modelos = () => lerModelos(db);
  const recusou = tel => !!db.prepare('SELECT 1 FROM sem_promocao WHERE chave = ?').get(chaveTelefone(tel));
  /** Os aparelhos deixados juntos, se o contato continua sendo o mesmo. */
  const deixadosJuntos = t => t.grupo ? db.prepare('SELECT id, modelo, status, previsao FROM tickets WHERE grupo = ? AND telefone = ? ORDER BY id').all(t.grupo, t.telefone) : [t];
  const verTicket = ({ busca, ...t }) => ({ ...t, junto: deixadosJuntos(t).filter(x => x.id !== t.id).map(({ id, modelo, status, previsao }) => ({ id, modelo, status, previsao })), pecas: estoque.pecasDe(t.id), contato: contatos.nome(t.telefone), problemas: JSON.parse(t.problemas), triagem: t.triagem ? JSON.parse(t.triagem) : null, anexos: anexos.listar(t.id) });
  const agendamento = id => db.prepare('SELECT * FROM agendamentos WHERE id = ?').get(id) ?? falhar('Agendamento não encontrado', 404);
  const instante = v => Number.isSafeInteger(v) && v > 0 && v < 4e12 ? v : falhar('Escolha o dia e a hora');
  const lerPrevisao = v => v == null || v === '' ? null : instante(v);
  const ticket = id => db.prepare('SELECT * FROM tickets WHERE id = ?').get(id) ?? falhar('Ticket não encontrado', 404);
  // Sem a imagem, que só é lida quando vai aparecer.
  const promocao = (id, colunas = 'id, texto') => db.prepare(`SELECT ${colunas} FROM promocoes WHERE id = ?`).get(id) ?? falhar('Promoção não encontrada', 404);
  const lerPin = v => /^\d{6}$/.test(v ?? '') ? v : falhar('O código precisa ter 6 números');

  function lerContato(c) {
    const nome = texto(c.nome, 120) || falhar('Informe o nome do cliente');
    const telefone = normalizarTelefone(c.telefone) ?? falhar('Telefone inválido. Use DDD e número.');
    const cpf = soDigitos(c.cpf);
    if (cpf && !cpfValido(cpf)) falhar('CPF inválido');
    return { nome, telefone, cpf };
  }
  function lerTicket(c, { nome, telefone, cpf } = lerContato(c)) {
    const modelo = texto(c.modelo, 120) || falhar('Informe o modelo do aparelho');
    const problemas = (Array.isArray(c.problemas) ? c.problemas : []).map(p => texto(p, 80)).filter(Boolean).slice(0, 30);
    const descricao = texto(c.descricao, 2000);
    if (!problemas.length && !descricao) falhar('Marque um problema ou escreva uma descrição');
    const valor = lerValor(c.valor);
    if (valor === undefined) falhar('Valor inválido. Exemplo: 150 ou 150,50');
    return [nome, cpf, telefone, modelo, JSON.stringify(problemas), descricao, valor, lerPrevisao(c.previsao), textoBusca({ nome, modelo, cpf, telefone })];
  }

  /** "15" ou "12,5" por cento. Vazio = sem acréscimo. */
  function lerAcrescimo(v) {
    const t = String(v ?? '').replace(/%|\s/g, '').replace(',', '.');
    if (!t) return null;
    return /^\d{1,4}(\.\d{1,2})?$/.test(t) && Number(t) <= 1000 ? Number(t) || null : falhar('Porcentagem inválida. Use de 0 a 1000.');
  }
  /** Peças e porcentagem da ficha, dentro da transação de quem chama. Quem não manda os campos não mexe neles. */
  function gravarPecas(id, c) {
    if ('acrescimo' in c) db.prepare('UPDATE tickets SET acrescimo = ? WHERE id = ?').run(lerAcrescimo(c.acrescimo), id);
    if ('mao_obra' in c) {
      const mao = typeof c.mao_obra === 'number' ? c.mao_obra : lerValor(c.mao_obra);
      if (mao === undefined || !(mao === null || Number.isSafeInteger(mao) && mao >= 0)) falhar('Mão de obra inválida. Exemplo: 150 ou 150,50');
      db.prepare('UPDATE tickets SET mao_obra = ? WHERE id = ?').run(mao || null, id);
    }
    if (c.pecas) estoque.acertarPecas(id, c.pecas, !!c.semEstoque);
  }

  function lerAgendamento(c) {
    const inicio = instante(c.inicio), duracao = Number(c.duracao);
    if (!Number.isInteger(duracao) || duracao < 15 || duracao > 720) falhar('Duração inválida');
    const nome = texto(c.nome, 120) || falhar('Informe o nome do cliente');
    const telefone = soDigitos(c.telefone) ? normalizarTelefone(c.telefone) ?? falhar('Telefone inválido. Use DDD e número.') : '';
    return [inicio, duracao, nome, telefone, texto(c.modelo, 120), texto(c.servico, 120), texto(c.observacao, 1000)];
  }

  function lerTriagem(c, antes) {
    const lista = v => (Array.isArray(v) ? v : []).map(x => texto(x, 60)).filter(Boolean).slice(0, 30);
    const testes = {};
    for (const [k, v] of Object.entries(c.testes ?? {}).slice(0, 40)) if (['ok', 'defeito'].includes(v)) testes[texto(k, 60)] = v;
    return { testes, marcas: lista(c.marcas), acessorios: lista(c.acessorios), observacao: texto(c.observacao, 1000), feita_em: antes?.feita_em ?? Date.now(), alterada_em: Date.now() };
  }

  const imagemJpeg = v => {
    const b = Buffer.from(String(v), 'base64');
    if (b[0] !== 0xff || b[1] !== 0xd8) falhar('Imagem inválida');
    return b;
  };

  function lerPromo(c) {
    return [texto(c.titulo, 80) || falhar('Dê um título para a promoção'), texto(c.texto, 1500) || falhar('Escreva a mensagem da promoção')];
  }

  /** Mesma montagem para a prévia e para o envio: o que aparece na tela é o que vai. */
  function montar({ tipo, destinos, promocaoId }) {
    if (!Array.isArray(destinos) || !destinos.length) falhar('Escolha pelo menos um cliente');
    if (destinos.length > 500) falhar('Escolha no máximo 500 clientes por vez');
    const vistos = new Set(), m = modelos();
    if (!['promo', 'pronto', 'previsao', 'lembrete', 'entrada'].includes(tipo)) falhar('Tipo de envio inválido');
    const promo = tipo === 'promo' ? promocao(promocaoId) : null;
    const lista = [];
    for (const d of destinos) {
      if (tipo === 'entrada') {
        const t = ticket(d.ticketId), aparelhos = deixadosJuntos(t).filter(x => x.status !== 'entregue' || x.id === t.id), nome = contatos.nome(t.telefone);
        lista.push({ telefone: t.telefone, nome, ticketId: t.id, texto: mensagemEntrada(m.entrada, { nome, aparelhos }) });
        continue;
      }
      if (tipo === 'lembrete' || tipo === 'previsao') {
        const x = tipo === 'lembrete' ? agendamento(d.agendamentoId) : ticket(d.ticketId);
        if (vistos.has(x.id)) continue;
        vistos.add(x.id);
        if (!x.telefone) falhar('Este agendamento está sem telefone');
        const previsao = tipo === 'previsao' ? d.previsao ? instante(d.previsao) : x.previsao : null;
        if (tipo === 'previsao' && !previsao) falhar(`Escolha a nova previsão para ${x.modelo}, de ${x.nome}`);
        const nome = contatos.nome(x.telefone);
        // Vários aparelhos do mesmo cliente para o mesmo dia: uma mensagem só, falando de todos.
        const igual = tipo === 'previsao' && lista.find(l => l.telefone === x.telefone && l.previsao === previsao);
        if (igual) {
          igual.ticketIds.push(x.id); igual.modelos.push(x.modelo);
          igual.texto = preencher(m.previsao, { nome, aparelho: juntar(igual.modelos), prazo: frasePrazo(previsao) });
          continue;
        }
        lista.push({
          ...(tipo === 'previsao' && { ticketIds: [x.id], modelos: [x.modelo] }),
          telefone: x.telefone, nome, previsao, ticketId: tipo === 'previsao' ? x.id : null, agendamentoId: tipo === 'lembrete' ? x.id : null,
          texto: preencher(m[tipo], { nome, aparelho: x.modelo, prazo: frasePrazo(previsao ?? x.inicio) }),
        });
        continue;
      }
      const t = d.ticketId && !promo ? ticket(d.ticketId) : null;
      const telefone = t?.telefone ?? normalizarTelefone(d.telefone) ?? normalizarTelefone('+' + soDigitos(d.telefone))
        ?? falhar(`Telefone inválido: ${texto(d.telefone, 30)}`);
      const unico = t ? `t${t.id}` : chaveTelefone(telefone);
      if (vistos.has(unico)) continue;
      vistos.add(unico);
      const nome = contatos.nome(telefone);
      lista.push({
        telefone, nome, ticketId: t?.id ?? null, promocaoId: promo?.id ?? null, recusou: !!promo && recusou(telefone),
        texto: promo ? mensagemPromo(promo.texto, nome) : mensagemPronto(m, { nome, aparelho: t?.modelo ?? texto(d.aparelho, 120) }),
      });
    }
    return lista;
  }

  /** Põe na fila de envio e já começa a mandar. */
  function enviar(corpo) {
    if (!wa.conectado()) falhar('Conecte o WhatsApp antes de enviar', 409);
    const lista = montar(corpo).filter(d => !d.recusou);
    if (!lista.length) falhar('Todos os escolhidos pediram para não receber promoções');
    const por = db.prepare('INSERT INTO envios (tipo, telefone, nome, texto, ticket_id, promocao_id, agendamento_id, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const prazo = db.prepare('UPDATE tickets SET previsao = ?, atualizado_em = ? WHERE id = ?');
    db.exec('BEGIN');
    try {
      for (const d of lista) {
        if (d.previsao) for (const id of d.ticketIds) prazo.run(d.previsao, Date.now(), id);
        por.run(corpo.tipo, d.telefone, d.nome, d.texto, d.ticketId ?? null, d.promocaoId ?? null, d.agendamentoId ?? null, Date.now());
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    eventos.avisar('envios');
    fila.processar();
    return { total: lista.length };
  }

  /** Entregou com valor: o dinheiro entrou agora. Voltou atrás na entrega: o recebimento automático volta junto. */
  function acertarRecebido(id) {
    const t = ticket(id);
    if (t.status === 'entregue' && !t.pago_em && t.valor > 0) db.prepare('UPDATE tickets SET pago_em = ?, pago_auto = 1 WHERE id = ?').run(Date.now(), id);
    else if (t.pago_em && (!t.valor || (t.pago_auto && t.status !== 'entregue'))) db.prepare('UPDATE tickets SET pago_em = NULL, pago_auto = 0 WHERE id = ?').run(id);
    eventos.avisar('faturamento');
  }
  const EM_ABERTO = ['fila', 'conserto'];
  const RASCUNHOS = ['ticket', 'agendamento'];
  const usados = (coluna, tabela) => db.prepare(`SELECT ${coluna} v FROM ${tabela} WHERE ${coluna} != '' GROUP BY ${coluna} ORDER BY count(*) DESC, max(id) DESC LIMIT 400`).all().map(l => l.v);

  const SEM_IMAGEM = 'id, titulo, texto, criado_em, imagem IS NOT NULL AS tem_imagem';

  const rotas = {
    // Só o que cabe na tela: a lista continua rápida com anos de tickets.
    'GET /api/tickets': ({ busca }) => {
      const filtro = busca.get('filtro') ?? 'abertos', q = limpar(busca.get('q')).trim();
      const limite = Math.min(500, Number(busca.get('limite')) || 60), onde = [], valores = [];
      if (STATUS.includes(filtro)) { onde.push('status = ?'); valores.push(filtro); }
      else if (filtro === 'conserto-aberto') onde.push("status IN ('fila', 'conserto')");
      else if (filtro === 'sem-valor') onde.push("status = 'entregue' AND valor IS NULL");
      else if (filtro === 'atrasados') { onde.push("previsao < ? AND status IN ('fila', 'conserto')"); valores.push(Date.now()); }
      else if (!q) onde.push("status != 'entregue'");
      const contem = t => `%${t.replace(/[\\%_]/g, '\\$&')}%`;
      if (q && !/[a-z]/.test(q)) {
        const n = soDigitos(q);
        onde.push("(busca LIKE ? ESCAPE '\\' OR id = ?)");
        valores.push(contem(n || q), Number(n) || 0);
      } else for (const p of q.split(/\s+/).filter(Boolean).slice(0, 8)) { onde.push("busca LIKE ? ESCAPE '\\'"); valores.push(contem(p)); }
      const lista = db.prepare(`SELECT id, nome, modelo, telefone, status, previsao, avisado_em FROM tickets
        ${onde.length ? 'WHERE ' + onde.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`).all(...valores, limite + 1);
      return { lista: lista.slice(0, limite), mais: lista.length > limite };
    },
    'GET /api/tickets/:id': ({ id }) => { const t = verTicket(ticket(id)); return { ...t, naoLidas: conversas.novasDe(t.telefone) }; },
    'GET /api/resumo': () => {
      const hoje = new Date().setHours(0, 0, 0, 0), fim = new Date(hoje).setDate(new Date(hoje).getDate() + 1);
      const n = Object.fromEntries(db.prepare("SELECT status, count(*) n FROM tickets WHERE status != 'entregue' GROUP BY status").all().map(l => [l.status, l.n]));
      return {
        atrasados: db.prepare("SELECT count(*) n FROM tickets WHERE previsao < ? AND status IN ('fila', 'conserto')").get(Date.now()).n,
        copiaAtrasada: copia?.atraso() ?? 0, fila: n.fila ?? 0, conserto: n.conserto ?? 0, pronto: n.pronto ?? 0,
        agenda: db.prepare("SELECT id, inicio, nome, modelo, servico FROM agendamentos WHERE inicio >= ? AND inicio < ? AND status = 'marcado' ORDER BY inicio").all(hoje, fim),
      };
    },
    'GET /api/sugestoes': ({ busca }) => {
      const q = limpar(busca.get('q')).trim();
      if (q.length < 2) return [];
      // Serve para nome, telefone ou CPF: sem letras, compara só os números.
      const n = /[a-z]/.test(q) ? '' : soDigitos(q), vistos = new Map();
      if (!n && !/[a-z]/.test(q)) return [];
      const bate = c => n ? c.telefone.includes(n) || c.cpf.includes(n) : limpar(c.nome).includes(q);
      const por = c => { const k = chaveTelefone(c.telefone); if (!vistos.has(k) && bate(c)) vistos.set(k, c); };
      db.prepare("SELECT nome, telefone, cpf FROM tickets WHERE busca LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 200").all(`%${(n || q).replace(/[\\%_]/g, '\\$&')}%`).forEach(por);
      if (vistos.size < 8) db.prepare("SELECT nome, telefone, '' AS cpf FROM agendamentos WHERE telefone != '' ORDER BY id DESC LIMIT 500").all().forEach(por);
      if (vistos.size < 8) db.prepare("SELECT nome, telefone, cpf FROM clientes WHERE ativo = 1 AND telefone != '' AND busca LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 200").all(`%${(n || q).replace(/[\\%_]/g, '\\$&')}%`).forEach(por);
      return [...vistos.values()].slice(0, 8);
    },
    // Só sugestões. Os aparelhos e serviços que a loja mais atende vêm primeiro.
    'GET /api/completar': ({ busca }) => {
      const q = texto(busca.get('q'), 200), tipo = busca.get('tipo');
      if (tipo === 'servico') return filtrar([...usados('servico', 'agendamentos'), ...SERVICOS], q).map(t => ({ texto: t }));
      const modelos = [...usados('modelo', 'tickets'), ...APARELHOS];
      if (tipo === 'modelo') return filtrar(modelos, q).map(t => ({ texto: t }));
      return completarFrase(String(busca.get('q') ?? '').slice(0, 200), { modelos, clientes: db.prepare('SELECT nome FROM tickets GROUP BY nome ORDER BY max(id) DESC LIMIT 2000').all().map(l => l.nome) });
    },

    // O que está sendo digitado e ainda não foi salvo: sobrevive a queda de energia e a desligamento.
    'GET /api/rascunhos': () => Object.fromEntries(RASCUNHOS.map(k => [k, lerConfig(db, 'rascunho_' + k) ?? null])),
    'PUT /api/rascunhos': ({ corpo }) => {
      if (!RASCUNHOS.includes(corpo.tipo)) falhar('Rascunho inválido');
      if (corpo.dados) gravarConfig(db, 'rascunho_' + corpo.tipo, corpo.dados);
      else db.prepare('DELETE FROM config WHERE chave = ?').run('rascunho_' + corpo.tipo);
      return {};
    },

    'GET /api/copia': () => copia?.estado() ?? { ligada: false },
    'GET /api/copia/discos': () => copia?.discos() ?? [],
    'POST /api/copia': async ({ corpo }) => { await copia.ligar(String(corpo.disco ?? '')); return copia.estado(); },
    'POST /api/copia/agora': async () => { if (!await copia.fazer()) falhar((await copia.estado()).erro || 'O pendrive da cópia não está conectado', 409); return copia.estado(); },
    'DELETE /api/copia': () => { copia.desligar(); return {}; },
    'GET /api/manutencao': async () => ({ conferencia: ultimaConferencia(db), modulos: modulos.estado(), inicio: await inicio.estado(), guardiao: guardiao.presente }),
    'POST /api/manutencao/verificar': () => { modulos.verificar(); return {}; },
    'PUT /api/manutencao/inicio': async ({ corpo }) => { await inicio.mudar(!!corpo.ligado); return inicio.estado(); },
    'POST /api/encerrar': () => { guardiao.presente ? guardiao.encerrar() : falhar('Feche a janela para encerrar'); return {}; },
    'POST /api/tickets': ({ corpo }) => {
      const agora = Date.now(), ag = Number.isSafeInteger(corpo.agendamentoId) && db.prepare('SELECT id FROM agendamentos WHERE id = ?').get(corpo.agendamentoId);
      const contato = lerContato(corpo), varios = Array.isArray(corpo.aparelhos) ? corpo.aparelhos : [corpo];
      if (!varios.length || varios.length > MAX_APARELHOS) falhar(`Escolha de 1 a ${MAX_APARELHOS} aparelhos`);
      const fichas = varios.map((a, i) => {
        try { return lerTicket(a ?? {}, contato); } catch (e) { throw varios.length > 1 && e instanceof Erro ? new Erro(e.status, `Aparelho ${i + 1}: ${e.message}`) : e; }
      });
      const por = db.prepare('INSERT INTO tickets (nome, cpf, telefone, modelo, problemas, descricao, valor, previsao, busca, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      let ids;
      // Ou entram todos os aparelhos, ou nenhum.
      db.exec('BEGIN');
      try {
        ids = fichas.map(x => Number(por.run(...x, agora, agora).lastInsertRowid));
        varios.forEach((a, i) => {
          try { gravarPecas(ids[i], { ...a, semEstoque: corpo.semEstoque }); } catch (e) { throw varios.length > 1 && e instanceof Erro ? new Erro(e.status, `Aparelho ${i + 1}: ${e.message}`) : e; }
        });
        if (ids.length > 1) for (const id of ids) db.prepare('UPDATE tickets SET grupo = ? WHERE id = ?').run(ids[0], id);
        if (ag) db.prepare("UPDATE agendamentos SET status = 'chegou', ticket_id = ? WHERE id = ?").run(ids[0], ag.id);
        clientes.garantir(contato);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      if (varios.some(a => a.pecas?.length)) estoque.mudou();
      // O ticket já está salvo: se a mensagem não puder sair, isso é avisado e não vira erro.
      let aviso = null;
      if (corpo.avisar) try { enviar({ tipo: 'entrada', destinos: [{ ticketId: ids[0] }] }); aviso = 'enviando'; } catch (e) {
        if (!(e instanceof Erro)) console.error(e);
        aviso = 'nao-saiu';
      }
      return { ...verTicket(ticket(ids[0])), ids, aviso };
    },
    'PUT /api/tickets/:id': ({ id, corpo }) => {
      const antes = ticket(id), campos = lerTicket(corpo);
      transacao(db, () => {
        gravarPecas(id, corpo);
        db.prepare('UPDATE tickets SET nome = ?, cpf = ?, telefone = ?, modelo = ?, problemas = ?, descricao = ?, valor = ?, previsao = ?, busca = ?, atualizado_em = ? WHERE id = ?')
          .run(...campos, Date.now(), id);
        clientes.corrigir(antes, lerContato(corpo));
      });
      if (corpo.pecas) estoque.mudou();
      acertarRecebido(id);
      return verTicket(ticket(id));
    },
    'POST /api/tickets/:id/status': ({ id, corpo }) => {
      ticket(id);
      if (!STATUS.includes(corpo.status)) falhar('Situação inválida');
      db.prepare('UPDATE tickets SET status = ?, atualizado_em = ? WHERE id = ?').run(corpo.status, Date.now(), id);
      acertarRecebido(id);
      return verTicket(ticket(id));
    },
    // Recebeu antes da entrega, ou corrigiu o valor ou a data.
    'POST /api/tickets/:id/pagamento': ({ id, corpo }) => {
      ticket(id);
      const valor = lerValor(corpo.valor);
      if (valor === undefined) falhar('Valor inválido. Exemplo: 150 ou 150,50');
      if (corpo.recebido && valor == null) falhar('Informe o valor. Se não foi cobrado, escreva 0.');
      const em = corpo.recebido && valor ? instante(corpo.em) : null;
      if (em > Date.now() + 60_000) falhar('A data do recebimento ainda não chegou');
      if (corpo.forma && !FORMAS.includes(corpo.forma)) falhar('Escolha a forma de pagamento');
      db.prepare('UPDATE tickets SET valor = ?, pago_em = ?, pago_auto = 0, pagamento = ?, atualizado_em = ? WHERE id = ?').run(valor, em, em ? corpo.forma ?? '' : '', Date.now(), id);
      eventos.avisar('faturamento');
      return verTicket(ticket(id));
    },
    'GET /api/faturamento': ({ busca }) => {
      const de = instante(Number(busca.get('de'))), ate = instante(Number(busca.get('ate')));
      if (ate <= de) falhar('O fim precisa ser depois do começo');
      if (ate - de > 3700 * 864e5) falhar('Escolha até 10 anos');
      return calcularFaturamento(db, { de, ate, anterior: busca.get('anterior') ? instante(Number(busca.get('anterior'))) : null, ordem: busca.get('ordem'), limite: Math.min(5000, Number(busca.get('limite')) || 100) });
    },
    'POST /api/tickets/:id/previsao': ({ id, corpo }) => {
      const t = ticket(id), previsao = lerPrevisao(corpo.previsao);
      // junto: muda também os outros aparelhos do mesmo cliente que ainda estão em aberto.
      const ids = [id, ...(corpo.junto ? deixadosJuntos(t).filter(x => x.id !== id && EM_ABERTO.includes(x.status)).map(x => x.id) : [])];
      for (const x of ids) db.prepare('UPDATE tickets SET previsao = ?, atualizado_em = ? WHERE id = ?').run(previsao, Date.now(), x);
      return verTicket(ticket(id));
    },
    'PUT /api/tickets/:id/triagem': ({ id, corpo }) => {
      const antes = ticket(id).triagem;
      db.prepare('UPDATE tickets SET triagem = ?, atualizado_em = ? WHERE id = ?').run(JSON.stringify(lerTriagem(corpo, antes && JSON.parse(antes))), Date.now(), id);
      return verTicket(ticket(id));
    },
    'DELETE /api/tickets/:id': async ({ id }) => {
      const t = ticket(id), pecas = estoque.pecasDe(id);
      transacao(db, () => {
        // Conserto que não aconteceu: as peças voltam. Se já foi entregue, elas foram usadas de verdade.
        if (t.status !== 'entregue') for (const p of pecas) estoque.mexer(p.id, 'devolucao', p.qtd, { obs: 'Ticket ' + id + ' excluído' });
        db.prepare('DELETE FROM tickets WHERE id = ?').run(id);
      });
      if (pecas.length) estoque.mudou();
      eventos.avisar('faturamento');
      await anexos.apagarTicket(id);
      return {};
    },
    'PUT /api/anexos/:id/mini': ({ id, corpo }) => { anexos.miniatura(id, imagemJpeg(corpo.mini)); return {}; },
    'DELETE /api/anexos/:id': async ({ id }) => { await anexos.apagar(id); return {}; },

    'GET /api/agenda': ({ busca }) => {
      const de = instante(Number(busca.get('de'))), ate = instante(Number(busca.get('ate')));
      return {
        agendamentos: db.prepare('SELECT * FROM agendamentos WHERE inicio >= ? AND inicio < ? ORDER BY inicio, id').all(de, ate),
        prazos: db.prepare("SELECT id, nome, modelo, status, previsao FROM tickets WHERE previsao >= ? AND previsao < ? AND status != 'entregue' ORDER BY previsao").all(de, ate),
      };
    },
    'POST /api/agenda': ({ corpo }) => agendamento(db.prepare('INSERT INTO agendamentos (inicio, duracao, nome, telefone, modelo, servico, observacao, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(...lerAgendamento(corpo), Date.now()).lastInsertRowid),
    // Aceita só o que mudou: arrastar no calendário manda apenas horário e duração.
    'PUT /api/agenda/:id': ({ id, corpo }) => {
      const antes = agendamento(id), dados = lerAgendamento({ ...antes, telefone: antes.telefone && '+' + antes.telefone, ...corpo });
      db.prepare('UPDATE agendamentos SET inicio = ?, duracao = ?, nome = ?, telefone = ?, modelo = ?, servico = ?, observacao = ? WHERE id = ?').run(...dados, id);
      if (dados[0] !== antes.inicio) db.prepare('UPDATE agendamentos SET lembrado_em = NULL WHERE id = ?').run(id);
      return agendamento(id);
    },
    'POST /api/agenda/:id/status': ({ id, corpo }) => {
      agendamento(id);
      if (!['marcado', 'chegou', 'faltou'].includes(corpo.status)) falhar('Situação inválida');
      db.prepare('UPDATE agendamentos SET status = ? WHERE id = ?').run(corpo.status, id);
      return agendamento(id);
    },
    'DELETE /api/agenda/:id': ({ id }) => { agendamento(id); db.prepare('DELETE FROM agendamentos WHERE id = ?').run(id); return {}; },

    // Um cliente por telefone, com o cadastro mais recente.
    'GET /api/clientes': () => {
      const mapa = new Map();
      for (const t of db.prepare('SELECT nome, telefone FROM tickets ORDER BY id DESC').all()) {
        const c = chaveTelefone(t.telefone);
        if (!mapa.has(c)) mapa.set(c, { ...t, nomeWhats: contatos.nome(t.telefone), recusou: recusou(t.telefone) });
      }
      return [...mapa.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    },
    'GET /api/contatos': ({ busca }) => contatos.buscar(busca.get('q')).map(c => ({ ...c, recusou: recusou(c.telefone) })),
    'POST /api/recusas': ({ corpo }) => {
      const tel = normalizarTelefone(corpo.telefone) ?? falhar('Telefone inválido');
      if (corpo.recusou) db.prepare('INSERT OR IGNORE INTO sem_promocao VALUES (?, ?)').run(chaveTelefone(tel), Date.now());
      else db.prepare('DELETE FROM sem_promocao WHERE chave = ?').run(chaveTelefone(tel));
      return {};
    },

    'POST /api/previa': ({ corpo }) => montar(corpo),
    // Prévia enquanto o ticket ainda está sendo preenchido.
    'POST /api/previa/entrada': ({ corpo }) => {
      const tel = normalizarTelefone(corpo.telefone), nome = tel ? contatos.nome(tel) : '';
      const aparelhos = (Array.isArray(corpo.aparelhos) ? corpo.aparelhos : []).slice(0, MAX_APARELHOS).map(a => ({ modelo: texto(a?.modelo, 120), previsao: Number.isSafeInteger(a?.previsao) && Math.abs(a.previsao) < 4e12 ? a.previsao : null }));
      return { nome, conectado: wa.conectado(), texto: mensagemEntrada(modelos().entrada, { nome, aparelhos }) };
    },
    'POST /api/enviar': ({ corpo }) => enviar(corpo),
    'GET /api/envios': () => ({
      pendentes: fila.pendentes(),
      lista: db.prepare(`SELECT e.id, e.tipo, e.telefone, e.nome, e.texto, e.status, e.erro, e.criado_em, e.enviado_em, coalesce(t.nome, a.nome) AS cliente
        FROM envios e LEFT JOIN tickets t ON t.id = e.ticket_id LEFT JOIN agendamentos a ON a.id = e.agendamento_id WHERE e.tipo NOT IN ('conversa', 'resposta') ORDER BY e.id DESC LIMIT 150`).all(),
    }),
    'POST /api/envios/cancelar': () => ({ total: fila.cancelar() }),
    'POST /api/envios/:id/repetir': ({ id }) => {
      if (!wa.conectado()) falhar('Conecte o WhatsApp antes de enviar', 409);
      const r = db.prepare("UPDATE envios SET status = 'fila', erro = '', wa_id = NULL WHERE id = ? AND status IN ('falhou', 'cancelado')").run(id);
      if (!r.changes) falhar('Este envio não pode ser repetido');
      eventos.avisar('envios');
      fila.processar();
      return {};
    },

    'GET /api/conversas': () => ({ lista: conversas.lista(), naoLidas: conversas.naoLidas() }),
    'GET /api/conversas/novas': () => ({ ...conversas.novas(), naoLidas: conversas.naoLidas(), fora: guardiao.presente }),
    'POST /api/conversas/mostradas': () => ({ pegas: conversas.mostradas() }),
    'GET /api/conversas/config': () => ({ ...configConversas(db), rapidas: lerConfig(db, 'rapidas') ?? RAPIDAS }),
    'PUT /api/conversas/config': ({ corpo }) => {
      const c = configConversas(db);
      if ('avisar' in corpo) c.avisar = !!corpo.avisar;
      gravarConfig(db, 'conversas', c);
      if ('rapidas' in corpo) gravarConfig(db, 'rapidas', String(corpo.rapidas).split('\n').map(l => texto(l, 300)).filter(Boolean).slice(0, 12));
      return {};
    },
    // Aqui o :id é o telefone.
    'GET /api/conversas/:id': ({ id }) => conversas.ver(id),
    'POST /api/conversas/:id/lida': ({ id }) => { conversas.lida(id); return {}; },
    'POST /api/conversas/:id/enviar': ({ id, corpo }) => {
      const t = texto(corpo.texto, 4000) || falhar('Escreva a mensagem');
      if (!wa.conectado()) falhar('Conecte o WhatsApp antes de enviar', 409);
      const { telefone, salvo } = conversas.ver(id);
      db.prepare("INSERT INTO envios (tipo, telefone, nome, texto, criado_em) VALUES ('conversa', ?, ?, ?, ?)").run(telefone, salvo, t, Date.now());
      conversas.lida(telefone);
      conversas.escreveu(telefone, t);
      fila.processar();
      return {};
    },
    'POST /api/contatos': async ({ corpo }) => {
      const nome = texto(corpo.nome, 100) || falhar('Informe o nome do contato');
      const telefone = normalizarTelefone(corpo.telefone) ?? falhar('Telefone inválido. Use DDD e número.');
      if (!wa.conectado()) falhar('Conecte o WhatsApp antes de salvar o contato', 409);
      await wa.salvarContato({ telefone, nome });
      contatos.renomear(telefone, nome);
      eventos.avisar('conversas');
      return { nome, telefone };
    },

    'GET /api/promocoes': () => db.prepare(`SELECT ${SEM_IMAGEM} FROM promocoes ORDER BY id DESC`).all(),
    'POST /api/promocoes': ({ corpo }) => {
      const img = corpo.imagem ? [imagemJpeg(corpo.imagem), imagemJpeg(corpo.miniatura)] : [null, null];
      const r = db.prepare('INSERT INTO promocoes (titulo, texto, imagem, miniatura, criado_em) VALUES (?, ?, ?, ?, ?)').run(...lerPromo(corpo), ...img, Date.now());
      return db.prepare(`SELECT ${SEM_IMAGEM} FROM promocoes WHERE id = ?`).get(r.lastInsertRowid);
    },
    'PUT /api/promocoes/:id': ({ id, corpo }) => {
      promocao(id);
      db.prepare('UPDATE promocoes SET titulo = ?, texto = ? WHERE id = ?').run(...lerPromo(corpo), id);
      // imagem ausente = não mexe; null = remove
      if (corpo.imagem !== undefined) {
        const img = corpo.imagem ? [imagemJpeg(corpo.imagem), imagemJpeg(corpo.miniatura)] : [null, null];
        db.prepare('UPDATE promocoes SET imagem = ?, miniatura = ? WHERE id = ?').run(...img, id);
      }
      return db.prepare(`SELECT ${SEM_IMAGEM} FROM promocoes WHERE id = ?`).get(id);
    },
    'DELETE /api/promocoes/:id': ({ id }) => {
      promocao(id);
      if (db.prepare("SELECT 1 FROM envios WHERE promocao_id = ? AND status IN ('fila', 'enviando')").get(id)) falhar('Esta promoção ainda está sendo enviada');
      db.prepare('DELETE FROM promocoes WHERE id = ?').run(id);
      return {};
    },
    'GET /api/promocoes/:id/imagem': ({ id }) => ({ jpeg: promocao(id, 'imagem').imagem ?? falhar('Sem imagem', 404) }),

    // O que sai no papel: endereço no alto e garantia embaixo.
    'GET /api/loja': () => lerLoja(db),
    'PUT /api/loja': ({ corpo }) => { gravarConfig(db, 'loja', { dados: texto(corpo.dados, 500), garantia: texto(corpo.garantia, 1500) }); return lerLoja(db); },
    'GET /api/modelos': () => ({ atual: modelos(), padrao: MODELOS_PADRAO }),
    'PUT /api/modelos': ({ corpo }) => {
      const m = modelos();
      for (const k in MODELOS_PADRAO) if (k in corpo) m[k] = texto(corpo[k], 1000) || falhar('As mensagens não podem ficar vazias');
      for (const k of COM_PRAZO) if (!m[k].includes('{prazo}')) falhar('As mensagens de previsão e de lembrete precisam ter {prazo}');
      if (!m.entrada.includes('{aparelhos}')) falhar('A mensagem de entrada precisa ter {aparelhos}');
      if (m.prontoSemNome.includes('{nome}')) falhar('A mensagem sem nome não pode usar {nome}');
      gravarConfig(db, 'modelos', m);
      return m;
    },

    'GET /api/alarmes': () => ({ ...alarmes.estado(), fora: guardiao.presente }),
    'PUT /api/alarmes': ({ corpo }) => { alarmes.configurar(corpo); return {}; },
    'POST /api/alarmes/testar': () => { alarmes.testar(); return {}; },
    'POST /api/alarmes/mostrado': () => { alarmes.mostrado(); return {}; },
    'POST /api/alarmes/entendi': () => { alarmes.entendi(); return {}; },
    'POST /api/alarmes/adiar': () => { alarmes.adiar(); return {}; },

    ...estoque.rotas, ...clientes.rotas,
    ...criarVendas({ db, falhar, texto, eventos, clientes, estoque }),
    ...criarTroca({ db, falhar, texto, eventos, estoque, pasta }),

    'GET /api/wa': () => wa.estado(),
    'POST /api/wa/conectar': () => { wa.conectar(); return {}; },
    'POST /api/wa/desconectar': async () => { await wa.desconectar(); return {}; },

    'POST /api/pin': ({ corpo }) => {
      tentarPin(lerPin(corpo.atual));
      gravarConfig(db, 'pin', embaralhar(lerPin(corpo.novo)));
      return {};
    },
  };

  const tabela = Object.entries(rotas).map(([k, fn]) => {
    const [metodo, caminho] = k.split(' ');
    return { metodo, fn, re: new RegExp('^' + caminho.replace(':id', '(\\d{1,15})') + '$') };
  });

  function tentarPin(pin) {
    const falta = Math.ceil((bloqueadoAte - Date.now()) / 1000);
    if (falta > 0) falhar(`Muitas tentativas. Espere ${falta} segundos.`, 429);
    if (confere(pin, lerConfig(db, 'pin'))) { erros = 0; return; }
    if (++erros >= 5) { bloqueadoAte = Date.now() + 60_000; erros = 0; }
    falhar('Código incorreto', 401);
  }

  const abrirSessao = res => {
    const s = randomBytes(32).toString('hex');
    sessoes.add(s);
    res.setHeader('Set-Cookie', `fc=${s}; HttpOnly; SameSite=Strict; Path=/`);
    return {};
  };

  async function lerCorpo(req, limite = 4e6) {
    if (!/^application\/json/.test(req.headers['content-type'] ?? '')) falhar('Formato inválido', 415);
    const partes = [];
    let n = 0;
    for await (const p of req) {
      if ((n += p.length) > limite) falhar('Arquivo grande demais', 413);
      partes.push(p);
    }
    let c;
    try { c = JSON.parse(Buffer.concat(partes).toString() || '{}'); } catch { falhar('Formato inválido'); }
    return c && typeof c === 'object' ? c : {};
  }

  async function api(req, res, url) {
    const cookie = /(?:^|;\s*)fc=([0-9a-f]{64})/.exec(req.headers.cookie ?? '')?.[1];
    const logado = sessoes.has(cookie);
    const rota = `${req.method} ${url.pathname}`;
    if (rota === 'GET /api/ping') return { app: 'fernando-cell' };
    if (rota === 'GET /api/sessao') return { configurado: !!lerConfig(db, 'pin'), logado };
    // Fotos e vídeos vão direto para o disco, sem passar inteiros pela memória.
    const envio = req.method === 'POST' && /^\/api\/tickets\/(\d{1,15})\/anexos$/.exec(url.pathname);
    if (envio) {
      if (!logado) falhar('Entre com o código', 401);
      return anexos.receber(req, ticket(Number(envio[1])));
    }
    const corpo = req.method === 'GET' ? {} : await lerCorpo(req, logado && url.pathname === '/api/importar' ? 2e8 : undefined);
    if (rota === 'POST /api/configurar') {
      if (lerConfig(db, 'pin')) falhar('O código já foi criado', 409);
      gravarConfig(db, 'pin', embaralhar(lerPin(corpo.pin)));
      return abrirSessao(res);
    }
    if (rota === 'POST /api/entrar') {
      if (!lerConfig(db, 'pin')) falhar('Crie um código primeiro', 409);
      tentarPin(lerPin(corpo.pin));
      return abrirSessao(res);
    }
    if (!logado) falhar('Entre com o código', 401);
    if (rota === 'POST /api/sair') { sessoes.delete(cookie); return {}; }
    const arquivo = req.method === 'GET' && /^\/api\/anexos\/(\d{1,15})(\/mini)?$/.exec(url.pathname);
    if (arquivo) {
      if (arquivo[2]) return { jpeg: anexos.obter(Number(arquivo[1])).mini ?? falhar('Sem miniatura', 404) };
      return anexos.entregar(req, res, Number(arquivo[1]), url.searchParams.has('baixar'));
    }
    for (const r of tabela) {
      const m = r.metodo === req.method && r.re.exec(url.pathname);
      if (!m) continue;
      const resposta = await r.fn({ id: m[1] && Number(m[1]), corpo, busca: url.searchParams });
      // Qualquer mudança em ticket, agenda ou previsão passa por aqui.
      if (req.method !== 'GET' && !/^\/api\/(alarmes\/|estoque|vendas|pessoas|importar|smb|conversas|contatos|rascunhos|manutencao|encerrar)/.test(url.pathname)) alarmes.sincronizar();
      return resposta;
    }
    falhar('Não encontrado', 404);
  }

  async function estatico(res, caminho) {
    const arquivo = join(PUBLICO, caminho === '/' ? 'index.html' : decodeURIComponent(caminho));
    if (!arquivo.startsWith(PUBLICO + sep)) falhar('Não encontrado', 404);
    const dados = await readFile(arquivo).catch(() => falhar('Não encontrado', 404));
    res.setHeader('Content-Type', TIPOS[extname(arquivo)] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(dados);
  }

  const servidor = createServer(async (req, res) => {
    const muda = req.method !== 'GET';
    if (muda) mexendo++;
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      // Só esta máquina e só a janela do app: barra outros sites abertos no navegador.
      const porta = req.socket.localPort;
      const donos = [`127.0.0.1:${porta}`, `localhost:${porta}`];
      if (!donos.includes(req.headers.host)) falhar('Acesso negado', 403);
      if (req.headers.origin && !donos.includes(req.headers.origin.replace(/^http:\/\//, ''))) falhar('Acesso negado', 403);
      const url = new URL(req.url, `http://${req.headers.host}`);
      if (url.pathname === '/api/eventos') return eventos.entrar(req, res);
      if (muda && pausado) falhar('O programa está fechando. Tente de novo quando ele voltar.', 503);
      if (url.pathname === '/som-alarme' || url.pathname === '/som-mensagem') {
        const som = await (url.pathname === '/som-alarme' ? somAlarme() : somMensagem());
        if (!som) falhar('Sem som', 404);
        res.setHeader('Content-Type', TIPOS[extname(som).toLowerCase()]);
        return res.end(await readFile(som));
      }
      if (!url.pathname.startsWith('/api/')) return await estatico(res, url.pathname);
      const r = await api(req, res, url);
      if (res.headersSent) return;
      res.setHeader('Cache-Control', 'no-store');
      if (r?.jpeg) { res.setHeader('Content-Type', 'image/jpeg'); return res.end(r.jpeg); }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(r));
    } catch (e) {
      if (!(e instanceof Erro)) console.error(e);
      if (res.headersSent) return res.destroy();
      res.statusCode = e.status ?? 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ erro: e instanceof Erro ? e.message : 'Algo deu errado. Tente de novo.' }));
    } finally { if (muda) mexendo--; }
  });
  /** Recusa alterações novas e espera as que estão no meio (como um vídeo subindo). Diz se todas terminaram. */
  servidor.pausar = async (limite = 12_000) => {
    pausado = true;
    for (const fim = Date.now() + limite; mexendo && Date.now() < fim;) await new Promise(r => setTimeout(r, 50));
    return !mexendo;
  };
  return servidor;
}

/** Avisos sem conteúdo ("mudou tal coisa"); os dados só saem pelas rotas com sessão. */
export function criarEventos() {
  const janelas = new Set(), juntos = new Set();
  const pulso = setInterval(() => { for (const r of janelas) r.write(': \n\n'); }, 25_000);
  pulso.unref();
  return {
    janelas: () => janelas.size,
    // Avisos repetidos em sequência (agenda chegando, promoção saindo) viram um só.
    avisar(nome) {
      if (juntos.has(nome)) return;
      juntos.add(nome);
      setTimeout(() => { juntos.delete(nome); for (const r of janelas) r.write(`data: ${nome}\n\n`); }, 120);
    },
    entrar(req, res) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 1500\n\n');
      janelas.add(res);
      req.on('close', () => janelas.delete(res));
    },
  };
}
