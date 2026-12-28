import { limpar, normalizarTelefone, soDigitos } from './regras.js';
import { procurar, transacao } from './busca.js';

export const FORMAS = ['Dinheiro', 'PIX', 'Débito', 'Crédito', 'Outro'];
const PRIMEIRA = 1_000_001;

export function criarVendas({ db, falhar, texto, eventos, clientes, estoque }) {
  const venda = id => db.prepare('SELECT * FROM vendas WHERE id = ?').get(id) ?? falhar('Venda não encontrada', 404);
  const centavos = (v, erro) => Number.isSafeInteger(v) && v >= 0 && v < 1e9 ? v : falhar(erro);
  const mudou = () => { for (const n of ['vendas', 'estoque', 'faturamento']) eventos.avisar(n); };
  function ver(id) {
    const { busca, chave, ...v } = venda(id);
    return {
      ...v, pagamentos: db.prepare('SELECT forma, valor FROM venda_pagamentos WHERE venda_id = ? ORDER BY rowid').all(id),
      itens: db.prepare('SELECT i.*, p.id produto FROM venda_itens i LEFT JOIN produtos p ON p.codigo = i.codigo AND p.ativo = 1 WHERE venda_id = ? ORDER BY i.id').all(id),
    };
  }

  function vender(c) {
    const chave = texto(c.chave, 60) || null, repetida = chave && db.prepare('SELECT id FROM vendas WHERE chave = ?').get(chave);
    if (repetida) return repetida.id;
    if (!Array.isArray(c.itens) || !c.itens.length) falhar('Coloque pelo menos um produto');
    if (c.itens.length > 200) falhar('Muitos itens em uma venda só');
    const itens = c.itens.map(i => {
      const qtd = Number(i.qtd);
      if (!Number.isInteger(qtd) || qtd < 1 || qtd > 9999) falhar('Quantidade inválida');
      const unitario = centavos(i.unitario, 'Preço inválido');
      if (i.produto == null) return { p: null, codigo: 0, nome: texto(i.nome, 120) || falhar('Dê um nome para o item'), qtd, unitario };
      const p = estoque.produto(i.produto);
      return { p, codigo: p.codigo, nome: p.nome, qtd, unitario };
    });
    // O mesmo produto pode estar em duas linhas, com preços diferentes.
    const sai = new Map();
    for (const i of itens) if (i.p && !i.p.servico) sai.set(i.p.id, (sai.get(i.p.id) ?? 0) + i.qtd);
    if (!c.semEstoque) for (const i of itens) if (sai.get(i.p?.id) > i.p?.estoque) falhar(`${i.nome}: só tem ${Math.max(0, i.p.estoque)} no estoque`, 409);
    const soma = itens.reduce((s, i) => s + i.qtd * i.unitario, 0), desconto = centavos(c.desconto ?? 0, 'Desconto inválido');
    if (desconto > soma) falhar('O desconto é maior que a venda');
    const total = soma - desconto, pagos = (Array.isArray(c.pagamentos) ? c.pagamentos : []).slice(0, 10).map(p => ({ forma: FORMAS.includes(p.forma) ? p.forma : falhar('Escolha a forma de pagamento'), valor: centavos(p.valor, 'Valor do pagamento inválido') })).filter(p => p.valor);
    const troco = pagos.reduce((s, p) => s + p.valor, 0) - total;
    if (troco < 0) falhar('Falta receber uma parte do valor');
    // Troco sai do dinheiro: no caixa fica só o que é da venda.
    if (troco) {
      const d = pagos.find(p => p.forma === 'Dinheiro' && p.valor >= troco) ?? falhar('O pagamento passou do valor da venda');
      d.valor -= troco;
    }
    const nome = texto(c.cliente?.nome, 120), telefone = soDigitos(c.cliente?.telefone) ? normalizarTelefone(c.cliente.telefone) ?? falhar('Telefone inválido. Use DDD e número.') : '';
    if (telefone && !nome) falhar('Informe o nome do cliente');
    const obs = texto(c.obs, 500), agora = Date.now();
    return transacao(db, () => {
      const id = db.prepare('SELECT max(coalesce(max(id), 0) + 1, ?) n FROM vendas').get(PRIMEIRA).n;
      const numero = String(db.prepare('SELECT coalesce(max(CAST(numero AS INTEGER)), 0) + 1 n FROM vendas').get().n).padStart(6, '0');
      const clienteId = c.cliente?.id && db.prepare('SELECT id FROM clientes WHERE id = ? AND nome = ? AND telefone = ?').get(Number(c.cliente.id) || 0, nome, telefone)?.id || clientes.garantir({ nome, telefone });
      const formas = [...new Set(pagos.filter(p => p.valor).map(p => p.forma))].join(' + ');
      db.prepare(`INSERT INTO vendas (id, numero, em, situacao, valor, desconto, troco, pagamento, cliente_id, cliente, telefone, servico, busca, chave) VALUES (?, ?, ?, 'paga', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, numero, agora, total, desconto, troco, formas, clienteId ?? null, nome, telefone, obs, limpar([nome, telefone, numero, ...itens.map(i => i.nome)].join(' ')), chave);
      let item = db.prepare('SELECT max(coalesce(max(id), 0) + 1, ?) n FROM venda_itens').get(PRIMEIRA).n;
      for (const i of itens) db.prepare('INSERT INTO venda_itens VALUES (?, ?, ?, ?, ?, ?, ?)').run(item++, id, i.codigo, i.nome, i.qtd, i.unitario, i.qtd * i.unitario);
      for (const p of pagos) if (p.valor) db.prepare('INSERT INTO venda_pagamentos VALUES (?, ?, ?)').run(id, p.forma, p.valor);
      for (const [pid, qtd] of sai) estoque.mexer(pid, 'venda', -qtd, { obs: numero, venda: id });
      return id;
    });
  }

  return {
    'GET /api/vendas': ({ busca }) => {
      const onde = [], valores = [], filtro = busca.get('filtro'), limite = Math.min(5000, Number(busca.get('limite')) || 80);
      procurar(busca.get('q'), onde, valores);
      onde.push(filtro === 'servicos' ? 'os IS NOT NULL' : 'os IS NULL');
      if (filtro === 'hoje') { onde.push('em >= ?'); valores.push(new Date().setHours(0, 0, 0, 0)); }
      if (filtro === 'canceladas') onde.push("situacao = 'cancelada'");
      const w = 'WHERE ' + onde.join(' AND ');
      const lista = db.prepare(`SELECT id, smb, numero, em, situacao, valor, cliente, os, aparelho,
        (SELECT nome FROM venda_itens WHERE venda_id = vendas.id AND codigo != 1 ORDER BY id LIMIT 1) item, (SELECT count(*) FROM venda_itens WHERE venda_id = vendas.id AND codigo != 1) itens
        FROM vendas ${w} ORDER BY em DESC, id DESC LIMIT ?`).all(...valores, limite + 1);
      return { lista: lista.slice(0, limite), mais: lista.length > limite, ...db.prepare(`SELECT count(*) n, coalesce(sum(CASE WHEN situacao = 'paga' THEN valor END), 0) total FROM vendas ${w}`).get(...valores) };
    },
    'GET /api/vendas/:id': ({ id }) => ver(id),
    'POST /api/vendas': ({ corpo }) => { const id = vender(corpo); mudou(); eventos.avisar('clientes'); return ver(id); },
    'POST /api/vendas/:id/cancelar': ({ id }) => {
      const v = venda(id);
      if (v.smb) falhar('Vendas do SMB são só para consulta');
      if (v.situacao !== 'paga') falhar('Esta venda já foi cancelada', 409);
      transacao(db, () => {
        db.prepare("UPDATE vendas SET situacao = 'cancelada', cancelada_em = ? WHERE id = ?").run(Date.now(), id);
        for (const m of db.prepare("SELECT produto_id, sum(qtd) qtd FROM estoque_mov WHERE venda_id = ? AND tipo = 'venda' GROUP BY produto_id").all(id)) estoque.mexer(m.produto_id, 'devolucao', -m.qtd, { obs: v.numero, venda: id });
      });
      mudou();
      return ver(id);
    },
  };
}
