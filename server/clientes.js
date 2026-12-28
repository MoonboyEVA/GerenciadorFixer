import { cpfValido, limpar, normalizarTelefone, soDigitos, variantesTelefone } from './regras.js';
import { procurar } from './busca.js';

export const buscaCliente = c => limpar(`${c.nome} ${c.cpf} ${c.telefone}`);

export function criarClientes({ db, falhar, texto, eventos, contatos }) {
  const cliente = id => db.prepare('SELECT * FROM clientes WHERE id = ? AND ativo = 1').get(id) ?? falhar('Cliente não encontrado', 404);
  const porTelefone = tel => { if (!tel) return null; const [a, b] = variantesTelefone(tel); return db.prepare('SELECT * FROM clientes WHERE telefone IN (?, ?) ORDER BY ativo DESC, id DESC LIMIT 1').get(a, b) ?? null; };

  /** Quem foi atendido entra no cadastro sozinho. Se já está lá, só completa o que falta. */
  function garantir({ nome, telefone = '', cpf = '' }) {
    if (!telefone || !nome) return null;
    const c = porTelefone(telefone), agora = Date.now();
    if (!c) return Number(db.prepare('INSERT INTO clientes (nome, telefone, cpf, busca, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?)').run(nome, telefone, cpf, buscaCliente({ nome, telefone, cpf }), agora, agora).lastInsertRowid);
    if (!c.ativo || (cpf && !c.cpf)) db.prepare('UPDATE clientes SET ativo = 1, cpf = ?, busca = ?, atualizado_em = ? WHERE id = ?').run(c.cpf || cpf, buscaCliente({ ...c, cpf: c.cpf || cpf }), agora, c.id);
    return c.id;
  }
  /** Nome ou telefone corrigido no ticket: o cadastro que nasceu com o erro é acertado, em vez de sobrar ao lado do certo. */
  function corrigir(antes, depois) {
    const c = porTelefone(antes.telefone), [a, b] = variantesTelefone(antes.telefone), mesmo = variantesTelefone(depois.telefone)[0] === a;
    if (c && c.smb == null && !c.mexido && c.nome === antes.nome) {
      const preso = mesmo ? db.prepare('SELECT 1 FROM tickets WHERE telefone IN (?, ?) AND nome = ?').get(a, b, antes.nome)
        : porTelefone(depois.telefone) || db.prepare('SELECT 1 FROM tickets WHERE telefone IN (?, ?)').get(a, b) || db.prepare('SELECT 1 FROM vendas WHERE cliente_id = ?').get(c.id);
      if (!preso) db.prepare('UPDATE clientes SET nome = ?, telefone = ?, busca = ?, atualizado_em = ? WHERE id = ?').run(depois.nome, depois.telefone, buscaCliente({ ...c, nome: depois.nome, telefone: depois.telefone }), Date.now(), c.id);
    }
    garantir(depois);
  }
  function ler(c, id = 0) {
    const nome = texto(c.nome, 120) || falhar('Informe o nome do cliente');
    const telefone = soDigitos(c.telefone) ? normalizarTelefone(c.telefone) ?? falhar('Telefone inválido. Use DDD e número.') : '', cpf = soDigitos(c.cpf);
    if (cpf && !cpfValido(cpf)) falhar('CPF inválido');
    const outro = porTelefone(telefone);
    if (outro?.ativo && outro.id !== id) falhar(`Este telefone já é de ${outro.nome}`, 409);
    return { nome, telefone, cpf, obs: texto(c.obs, 1000) };
  }
  function ver(id) {
    const { busca, ...c } = cliente(id), [a, b] = c.telefone ? variantesTelefone(c.telefone) : ['-', '-'];
    const vendas = db.prepare("SELECT id, smb, numero, em, situacao, valor, os, aparelho, (SELECT nome FROM venda_itens WHERE venda_id = vendas.id AND codigo != 1 ORDER BY id LIMIT 1) item FROM vendas WHERE cliente_id = ?1 OR (telefone != '' AND telefone IN (?2, ?3)) ORDER BY em DESC LIMIT 200").all(id, a, b);
    const tickets = db.prepare('SELECT id, modelo, status, valor, pago_em, criado_em FROM tickets WHERE telefone IN (?, ?) ORDER BY id DESC LIMIT 100').all(a, b);
    const pago = vendas.filter(v => v.situacao === 'paga').reduce((s, v) => s + v.valor, 0) + tickets.filter(t => t.pago_em).reduce((s, t) => s + (t.valor ?? 0), 0);
    return { ...c, contato: c.telefone ? contatos.nome(c.telefone) : '', vendas, tickets, pago };
  }

  return {
    garantir,
    corrigir,
    rotas: {
      'GET /api/pessoas': ({ busca }) => {
        const onde = ['ativo = 1'], valores = [], limite = Math.min(2000, Number(busca.get('limite')) || 80);
        procurar(busca.get('q'), onde, valores);
        const w = onde.join(' AND ');
        const lista = db.prepare(`SELECT id, nome, telefone FROM clientes WHERE ${w} ORDER BY nome COLLATE NOCASE, id LIMIT ?`).all(...valores, limite + 1);
        return { lista: lista.slice(0, limite), mais: lista.length > limite, total: db.prepare(`SELECT count(*) n FROM clientes WHERE ${w}`).get(...valores).n };
      },
      'GET /api/pessoas/:id': ({ id }) => ver(id),
      'POST /api/pessoas': ({ corpo }) => {
        const c = ler(corpo), agora = Date.now(), antigo = c.telefone && porTelefone(c.telefone);
        if (antigo) { db.prepare('UPDATE clientes SET nome = ?, cpf = ?, obs = ?, busca = ?, ativo = 1, mexido = 1, atualizado_em = ? WHERE id = ?').run(c.nome, c.cpf, c.obs, buscaCliente(c), agora, antigo.id); eventos.avisar('clientes'); return ver(antigo.id); }
        const id = Number(db.prepare('INSERT INTO clientes (nome, telefone, cpf, obs, busca, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?)').run(c.nome, c.telefone, c.cpf, c.obs, buscaCliente(c), agora, agora).lastInsertRowid);
        eventos.avisar('clientes');
        return ver(id);
      },
      'PUT /api/pessoas/:id': ({ id, corpo }) => {
        cliente(id);
        const c = ler(corpo, id);
        db.prepare('UPDATE clientes SET nome = ?, telefone = ?, cpf = ?, obs = ?, busca = ?, mexido = 1, atualizado_em = ? WHERE id = ?').run(c.nome, c.telefone, c.cpf, c.obs, buscaCliente(c), Date.now(), id);
        eventos.avisar('clientes');
        return ver(id);
      },
      'DELETE /api/pessoas/:id': ({ id }) => { cliente(id); db.prepare('UPDATE clientes SET ativo = 0, mexido = 1 WHERE id = ?').run(id); eventos.avisar('clientes'); return {}; },
      'POST /api/pessoas/:id/voltar': ({ id }) => { db.prepare('UPDATE clientes SET ativo = 1 WHERE id = ?').run(id); eventos.avisar('clientes'); return ver(id); },
    },
  };
}
