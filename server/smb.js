/** Traz para o app o que o exportador tirou do programa antigo (SMB Store). Ou entra tudo e confere, ou não entra nada. */
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { gravarConfig, lerConfig } from './banco.js';
import { grupoDe, marcaDe } from './categorias.js';
import { buscaCliente } from './clientes.js';
import { textoProduto } from './estoque.js';
import { limpar, normalizarTelefone, soDigitos, variantesTelefone } from './regras.js';

const PADRAO = 'CLIENTE PADRÃO'; // venda de balcão, sem cliente
const COD = 'NºCOD_VENDAS', PROD = 'CódigoDoProduto';
const centavos = v => Math.round((Number(v) || 0) * 100);
const instante = v => v ? new Date(v).getTime() : null; // sem fuso no texto: vale o horário deste computador
const limpo = v => { const t = String(v ?? '').trim(); return t === '0' ? '' : t; };
// "À vista" era o que o SMB já trazia marcado, sem dizer se foi em dinheiro: fica separado.
const FORMAS = { 'A VISTA': 'À vista', DINHEIRO: 'Dinheiro', PIX: 'PIX', 'DÉBITO': 'Débito', 'CRÉDITO': 'Crédito' };
const forma = v => limpo(v) && (FORMAS[limpo(v)] ?? 'Outro');

/** Importa se há uma exportação nova na pasta. Devolve o resumo, ou null se não havia nada a fazer. */
export function importarSmb(db, pasta, { deNovo = false, trocarEstoque = false } = {}) {
  const origem = join(pasta, 'smb'), indice = join(origem, 'pronto.json');
  if (!existsSync(indice)) return null;
  const ler = nome => JSON.parse(readFileSync(join(origem, nome + '.json'), 'utf8').replace(/^\uFEFF/, ''));
  const { em, tabelas } = ler('pronto'), antes = lerConfig(db, 'smb');
  if (antes?.exportado === em && !deNovo) return null;

  const dados = {};
  for (const [t, n] of Object.entries(tabelas)) {
    dados[t] = ler(t);
    if (dados[t].length !== n) throw new Error(`Importação do SMB: ${t} tem ${dados[t].length} linhas, deveria ter ${n}`);
  }
  const de = t => dados[t] ?? (() => { throw new Error('Importação do SMB: falta ' + t); })();
  const produtos = de('Tbl_Cad_Produtos'), vendas = de('Pedidos_Vendas'), itens = de('Detalhes_Vendas'), acertos = de('Tbl_Acertos_est'), clientes = de('Tbl_Cad_Clientes');

  // Depois que o estoque começou a ser usado aqui, quem manda é o app: uma exportação nova só atualiza o histórico.
  const usado = !trocarEstoque && !!db.prepare('SELECT 1 FROM estoque_mov m JOIN produtos p ON p.id = m.produto_id WHERE m.smb = 0 AND p.smb = 1 LIMIT 1').get();
  const copias = join(pasta, 'copias'), copia = join(copias, 'antes-do-smb.db');
  mkdirSync(copias, { recursive: true });
  rmSync(copia, { force: true });
  db.prepare('VACUUM INTO ?').run(copia);

  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM smb_arquivo; DELETE FROM vendas WHERE smb = 1; DELETE FROM estoque_mov WHERE smb = 1');
    const guardar = db.prepare('INSERT INTO smb_arquivo VALUES (?, ?, ?)');
    for (const [t, linhas] of Object.entries(dados)) guardar.run(t, linhas.length, gzipSync(JSON.stringify(linhas)));

    // O que foi corrigido no app (mexido) continua como está; a quantidade segue a regra acima.
    const achar = db.prepare('SELECT * FROM produtos WHERE codigo = ?'), ids = new Map();
    const criar = db.prepare(`INSERT INTO produtos (codigo, nome, grupo, marca, fornecedor, preco, estoque, minimo, servico, ativo, busca, criado_em, atualizado_em, smb) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`);
    const acertar = db.prepare('UPDATE produtos SET nome = ?, grupo = ?, marca = ?, fornecedor = ?, preco = ?, minimo = ?, servico = ?, ativo = ?, busca = ? WHERE id = ?');
    for (const p of produtos) {
      const nome = limpo(p.Produto) || 'Produto ' + p[PROD], grupo = grupoDe(nome), marca = marcaDe(nome, p.FABRICANTE), codigo = p[PROD], busca = textoProduto({ nome, grupo, marca, codigo });
      const veio = limpo(p.Forn_Prod), fornecedor = veio !== 'Fornecedor Padrão' ? veio : limpo(p.FABRICANTE) === 'UUF' ? 'UUF' : '';
      const dados = [fornecedor, centavos(p['Preço_Venda'])], fim = [p['EstMínimo'] ?? 0, grupo === 'Serviços' ? 1 : 0, p.ForaDeUso ? 0 : 1, busca], ja = achar.get(codigo), qtd = p.ESTOQUE_PROD ?? 0;
      if (!ja) { ids.set(codigo, Number(criar.run(codigo, nome, grupo, marca, ...dados, qtd, ...fim, instante(p.datacadastro) ?? Date.now(), Date.now()).lastInsertRowid)); continue; }
      ids.set(codigo, ja.id);
      if (!ja.mexido) acertar.run(nome, grupo, marca, ...dados, ...fim, ja.id);
      if (!usado) db.prepare('UPDATE produtos SET estoque = ?, atualizado_em = ? WHERE id = ?').run(qtd, Date.now(), ja.id);
    }
    const mov = db.prepare('INSERT INTO estoque_mov (produto_id, tipo, qtd, saldo, obs, em, smb) VALUES (?, ?, ?, ?, ?, ?, 1)');
    for (const a of acertos) if (ids.has(a[PROD])) mov.run(ids.get(a[PROD]), 'acerto', a.Qtde_Acertos ?? 0, a.Est_Atual ?? null, limpo(a.Obs), instante(a.Data) ?? 0);

    const pessoas = new Map();
    for (const c of clientes) {
      const p = { nome: limpo(c.GalCliente), telefone: normalizarTelefone(c.CELULAR) ?? normalizarTelefone(c.FONE) ?? '', cpf: soDigitos(c.CPF).length === 11 ? soDigitos(c.CPF) : '' };
      if (p.nome === PADRAO) { pessoas.set(c.CodDoCliente, { id: null, nome: '', telefone: '' }); continue; }
      p.nome ||= 'Cliente ' + c.CodDoCliente;
      // Já atendido no app com o mesmo telefone: é a mesma pessoa.
      const ja = db.prepare('SELECT * FROM clientes WHERE smb = ?').get(c.CodDoCliente) ?? (p.telefone && db.prepare('SELECT * FROM clientes WHERE smb IS NULL AND telefone IN (?, ?) LIMIT 1').get(...variantesTelefone(p.telefone)));
      if (!ja) p.id = Number(db.prepare('INSERT INTO clientes (smb, nome, telefone, cpf, busca, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?)').run(c.CodDoCliente, p.nome, p.telefone, p.cpf, buscaCliente(p), instante(c.DATA) ?? Date.now(), Date.now()).lastInsertRowid);
      else {
        p.id = ja.id;
        if (ja.smb && !ja.mexido) db.prepare('UPDATE clientes SET nome = ?, telefone = ?, cpf = ?, busca = ? WHERE id = ?').run(p.nome, p.telefone, p.cpf, buscaCliente(p), ja.id);
        else db.prepare('UPDATE clientes SET smb = ? WHERE id = ?').run(c.CodDoCliente, ja.id);
      }
      pessoas.set(c.CodDoCliente, p);
    }

    const nomes = new Map(produtos.map(p => [p[PROD], limpo(p.Produto)])), daVenda = new Map();
    for (const i of itens) (daVenda.get(i[COD]) ?? daVenda.set(i[COD], []).get(i[COD])).push(i);
    const porVenda = db.prepare(`INSERT INTO vendas (smb, id, numero, em, situacao, valor, desconto, pagamento, cliente_id, cliente, telefone, os, aparelho, problema, servico, usuario, busca)
      VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const porItem = db.prepare('INSERT INTO venda_itens (id, venda_id, codigo, nome, qtd, unitario, total) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const porParte = db.prepare('INSERT INTO venda_pagamentos VALUES (?, ?, ?)');
    for (const v of vendas) {
      const p = pessoas.get(v.GalCliente) ?? { id: null, nome: '', telefone: '' }, os = v.VENDA_OS ? v.N_OS : null;
      const escrito = limpo(v.Nome_Cliente ?? v.CLIENTE), nome = p.nome || (escrito === PADRAO ? '' : escrito), meus = daVenda.get(v[COD]) ?? [];
      const linhas = meus.map(i => [i.Seq_DetVendas, v[COD], i[PROD], limpo(i.Descricao) || nomes.get(i[PROD]) || '', i.QTDES_V ?? 0, centavos(i.VALOR_UNIT), centavos(i.Total_Liquido_Det)]);
      // Pagamento dividido: o SMB guarda a segunda parte em outro campo.
      const partes = [[forma(v.FORMA_PAGAMENTO), centavos(v.TOTAL_LIQUIDO_VENDA)], [forma(v.FORMA_PAGAMENTO2), centavos(v.TOTAL_LIQUIDO_VENDA2)]].filter(p => p[1]), valor = partes.reduce((s, p) => s + p[1], 0);
      const situacao = v.VED_ORC === 1 ? valor ? 'paga' : 'sem-valor' : v.Status === 'Cancelado' ? 'cancelada' : 'aberta';
      const pagamento = [...new Set(partes.map(p => p[0]))].filter(Boolean).join(' + ');
      porVenda.run(v[COD], limpo(v.NUMERO_VENDA), instante(v.Dt_CompletaVenda ?? v.DATA_VENDAS), situacao, valor, centavos(v.DESCONTO_VENDA), pagamento, p.id, nome, p.telefone, os,
        limpo(v.PRODUTO), limpo(v.PROBLEMA), [v.OBRA, v.LaudoTec, v.Obs_OS, v.Obs, v.Obs_int].map(limpo).filter(Boolean).join('\n'), limpo(v.TecnicoResp ?? v['Usuário']),
        limpar([nome, p.telefone, v.NUMERO_VENDA, os && 'os ' + os, v.PRODUTO, v.PROBLEMA, ...linhas.map(l => l[3])].filter(Boolean).join(' ')));
      for (const l of linhas) porItem.run(...l);
      for (const [f, quanto] of partes) porParte.run(v[COD], f || 'Outro', quanto);
    }

    // Confere o que ficou no banco com o que veio, antes de valer.
    const um = sql => db.prepare(sql).get().n, soma = (l, k) => l.reduce((s, x) => s + (Number(x[k]) || 0), 0);
    const DELAS = ' WHERE venda_id IN (SELECT id FROM vendas WHERE smb = 1)';
    const conferir = [
      ['vendas', um('SELECT count(*) n FROM vendas WHERE smb = 1'), vendas.length],
      ['itens', um('SELECT count(*) n FROM venda_itens' + DELAS), itens.length],
      ['quantidade vendida', um('SELECT coalesce(sum(qtd), 0) n FROM venda_itens' + DELAS), soma(itens, 'QTDES_V')],
      ['pagamentos', um('SELECT coalesce(sum(valor), 0) n FROM venda_pagamentos' + DELAS), um('SELECT coalesce(sum(valor), 0) n FROM vendas WHERE smb = 1')],
      ['valor', um('SELECT coalesce(sum(valor), 0) n FROM vendas WHERE smb = 1'), vendas.reduce((s, v) => s + centavos(v.TOTAL_LIQUIDO_VENDA) + centavos(v.TOTAL_LIQUIDO_VENDA2), 0)],
      ['clientes', um('SELECT count(*) n FROM clientes WHERE smb IS NOT NULL'), clientes.filter(c => limpo(c.GalCliente) !== PADRAO).length],
      ['tabelas', um('SELECT count(*) n FROM smb_arquivo'), Object.keys(tabelas).length],
      ['produtos', um('SELECT count(*) n FROM produtos WHERE smb = 1'), produtos.length], ['acertos', um('SELECT count(*) n FROM estoque_mov WHERE smb = 1'), acertos.length],
      ...usado ? [] : [['estoque', um('SELECT coalesce(sum(estoque), 0) n FROM produtos WHERE smb = 1'), soma(produtos, 'ESTOQUE_PROD')]],
    ];
    for (const [oque, tem, devia] of conferir) if (Math.abs(tem - devia) > 1e-6) throw new Error(`Importação do SMB: ${oque} deu ${tem}, deveria ser ${devia}`);
    const resumo = { exportado: em, importado: Date.now(), vendas: vendas.length, clientes: clientes.length, produtos: produtos.length, estoqueMantido: usado };
    gravarConfig(db, 'smb', resumo);
    db.exec('COMMIT');
    return resumo;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

