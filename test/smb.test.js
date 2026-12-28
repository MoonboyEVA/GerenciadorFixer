import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirBanco, gravarConfig, lerLoja } from '../server/banco.js';
import { criarClientes } from '../server/clientes.js';
import { grupoDe, marcaDe } from '../server/categorias.js';
import { criarEstoque } from '../server/estoque.js';
import { criarTroca } from '../server/troca.js';
import { criarVendas } from '../server/vendas.js';
import { calcularFaturamento } from '../server/faturamento.js';
import { importarSmb } from '../server/smb.js';

// Dados inventados, no formato do programa antigo.
const produto = (cod, nome, qtd, o = {}) => ({ CódigoDoProduto: cod, Produto: nome, Grupo_Material: 'Capas', Preço_Venda: 25.5, ESTOQUE_PROD: qtd, EstMínimo: 2, FABRICANTE: '0', Forn_Prod: 'Fornecedor Padrão', ForaDeUso: false, datacadastro: '2024-02-21T00:00:00', ...o });
const venda = (cod, o) => ({ NºCOD_VENDAS: cod, NUMERO_VENDA: String(cod).padStart(6, '0'), Dt_CompletaVenda: '2025-03-10T14:00:00', GalCliente: 1, VED_ORC: 1, VENDA_OS: 0, FORMA_PAGAMENTO: 'PIX', TOTAL_LIQUIDO_VENDA: 10, ...o });
const item = (seq, vendaCod, cod, qtd = 1) => ({ Seq_DetVendas: seq, NºCOD_VENDAS: vendaCod, CódigoDoProduto: cod, QTDES_V: qtd, VALOR_UNIT: 10, Total_Liquido_Det: 10 * qtd, Descricao: null });
const base = () => ({
  Tbl_Cad_Produtos: [produto(1, 'CODIGO ORDEM DE SERVIÇO', 900), produto(5, 'CAPA "AZUL"', 3), produto(9, 'PELÍCULA', -1)],
  Tbl_Cad_Clientes: [{ CodDoCliente: 1, GalCliente: 'CLIENTE PADRÃO' }, { CodDoCliente: 2, GalCliente: 'Fulano Exemplo', CELULAR: '(11) 90000-0000', CPF: '000' }],
  Tbl_Acertos_est: [{ CódigoDoProduto: 5, Qtde_Acertos: 3, Est_Atual: 3, Data: '2024-03-01T00:00:00', Obs: 'Ajuste de estoque' }],
  Pedidos_Vendas: [venda(1, { Nome_Cliente: 'CLIENTE PADRÃO' }), venda(2, { TOTAL_LIQUIDO_VENDA: 72, TOTAL_LIQUIDO_VENDA2: 77, valorpgto2: 77, FORMA_PAGAMENTO2: 'CRÉDITO' }),
    venda(3, { GalCliente: 2, VED_ORC: 2, VENDA_OS: 1, N_OS: 40, Status: 'Cancelado', TOTAL_LIQUIDO_VENDA: 500 }), venda(4, { GalCliente: 2, VENDA_OS: 1, N_OS: 41, Status: 'Faturado', TOTAL_LIQUIDO_VENDA: 100, PRODUTO: 'MOTO X' })],
  Detalhes_Vendas: [item(1, 1, 5), item(2, 2, 9, 2), item(3, 4, 1)],
  tbl_caixa: [{ idCaixa: 1 }],
});
function gravar(pasta, dados, em, mentir = 0) {
  mkdirSync(join(pasta, 'smb'), { recursive: true });
  for (const [k, v] of Object.entries(dados)) writeFileSync(join(pasta, 'smb', k + '.json'), JSON.stringify(v));
  writeFileSync(join(pasta, 'smb', 'pronto.json'), JSON.stringify({ em, tabelas: Object.fromEntries(Object.entries(dados).map(([k, v]) => [k, v.length + mentir])) }));
}
function montar(t) {
  const pasta = mkdtempSync(join(tmpdir(), 'fc-smb-')), db = abrirBanco(pasta);
  t.after(() => { db.close(); rmSync(pasta, { recursive: true, force: true }); });
  const o = { db, pasta, falhar: (m, status = 400) => { throw Object.assign(new Error(m), { status }); }, texto: (v, n) => String(v ?? '').trim().slice(0, n), eventos: { avisar() {} }, contatos: { nome: () => '' } };
  o.clientes = criarClientes(o); o.estoque = criarEstoque(o);
  const rotas = { ...o.estoque.rotas, ...o.clientes.rotas, ...criarVendas(o), ...criarTroca(o) };
  return { pasta, db, rotas, buscar: (rota, q = '') => rotas[rota]({ busca: new URLSearchParams(q) }) };
}

test('SMB: estoque, vendas e clientes entram inteiros, e só uma vez', t => {
  const { pasta, db, rotas, buscar } = montar(t);
  assert.equal(importarSmb(db, pasta), null);
  gravar(pasta, base(), 'a');
  assert.equal(importarSmb(db, pasta).vendas, 4);
  assert.equal(importarSmb(db, pasta), null);
  const e = buscar('GET /api/estoque');
  assert.deepEqual([e.produtos, e.unidades, e.zerados], [2, 3, 1], 'ordem de serviço não conta como mercadoria');
  assert.equal(buscar('GET /api/estoque', 'q=pelicula').lista[0].estoque, -1, 'a quantidade vem como estava');
  const v = buscar('GET /api/vendas'), os = buscar('GET /api/vendas', 'filtro=servicos');
  assert.deepEqual([v.n, v.total], [2, 1000 + 14900], 'balcão; pagamento dividido soma as duas partes');
  assert.deepEqual([os.n, os.total], [2, 10000], 'ordens de serviço à parte; cancelada não conta');
  const c = buscar('GET /api/pessoas');
  assert.deepEqual([c.total, c.lista[0].nome], [1, 'Fulano Exemplo'], 'cliente padrão não é pessoa');
  assert.deepEqual([rotas['GET /api/pessoas/:id']({ id: c.lista[0].id })].map(x => [x.vendas.length, x.pago])[0], [2, 10000]);
  assert.equal(rotas['GET /api/vendas/:id']({ id: 2 }).pagamento, 'PIX + Crédito');
  assert.equal(rotas['GET /api/vendas/:id']({ id: 1 }).cliente, '');
  assert.equal(rotas['GET /api/vendas/:id']({ id: 1 }).itens[0].nome, 'CAPA "AZUL"');
  assert.equal(buscar('GET /api/vendas', 'filtro=servicos&q=fulano moto').lista.length, 1);
  const f = calcularFaturamento(db, { de: +new Date(2025, 0, 1), ate: +new Date(2026, 0, 1), ordem: 'maior' });
  assert.deepEqual([f.total, f.n, f.entradas[0].valor, f.entradas[0].item], [25900, 3, 14900, 'PELÍCULA']);
  assert.deepEqual(f.formas.map(x => [x.forma, x.total]), [['PIX', 18200], ['Crédito', 7700]]);
  assert.equal(db.prepare('SELECT count(*) n FROM smb_arquivo').get().n, 6, 'todas as tabelas ficam guardadas');
});

test('SMB: exportação incompleta não deixa nada pela metade', t => {
  const { pasta, db } = montar(t);
  gravar(pasta, base(), 'a', 1);
  assert.throws(() => importarSmb(db, pasta), /deveria ter/);
  const ruim = base();
  ruim.Detalhes_Vendas.push(item(9, 777, 5));
  gravar(pasta, ruim, 'b');
  assert.throws(() => importarSmb(db, pasta));
  assert.equal(db.prepare('SELECT (SELECT count(*) FROM produtos) + (SELECT count(*) FROM vendas) + (SELECT count(*) FROM smb_arquivo) n').get().n, 0);
  gravar(pasta, base(), 'c');
  assert.ok(importarSmb(db, pasta));
});

test('SMB: importar de novo atualiza tudo, mas respeita o estoque já mexido no app', t => {
  const { pasta, db, rotas, buscar } = montar(t);
  gravar(pasta, base(), 'a');
  importarSmb(db, pasta);
  const nova = base();
  nova.Tbl_Cad_Produtos[1].ESTOQUE_PROD = 8;
  nova.Pedidos_Vendas.push(venda(5));
  gravar(pasta, nova, 'b');
  assert.equal(importarSmb(db, pasta).estoqueMantido, false);
  const capa = buscar('GET /api/estoque', 'q=capa azul').lista[0] ?? buscar('GET /api/estoque', 'q=azul').lista[0];
  assert.equal(capa.estoque, 8);
  const mover = (tipo, qtd) => rotas['POST /api/estoque/:id/mover']({ id: capa.id, corpo: { tipo, qtd } }).estoque;
  assert.equal(mover('saida', 2), 6);
  assert.throws(() => mover('saida', 7), /Só tem 6/);
  assert.throws(() => mover('entrada', '1.5'), /quantidade/);
  assert.throws(() => mover('entrada', -3), /quantidade/);
  assert.equal(mover('entrada', 4), 10);
  assert.equal(mover('contagem', 0), 0);
  nova.Pedidos_Vendas.push(venda(6));
  gravar(pasta, nova, 'c');
  assert.equal(importarSmb(db, pasta).estoqueMantido, true);
  assert.equal(rotas['GET /api/estoque/:id']({ id: capa.id }).estoque, 0);
  assert.equal(buscar('GET /api/vendas').n, 4);
  assert.equal(importarSmb(db, pasta, { deNovo: true, trocarEstoque: true }).estoqueMantido, false);
  assert.equal(rotas['GET /api/estoque/:id']({ id: capa.id }).estoque, 8, 'só troca se pedir');
});

test('SMB: endereço e garantia da loja vão para o papel, até alguém escrever outros', t => {
  const { pasta, db } = montar(t);
  assert.deepEqual(lerLoja(db), { dados: '', garantia: '' });
  gravar(pasta, { ...base(), Tbl_Cad_Empresa: [{ Cadastro_Empresa: 'FERNANDOCELL\r\nRUA EXEMPLO 1 \r\n', Dados_os: '90 dias\r\n\r\nGuarde a OS' }] }, 'a');
  importarSmb(db, pasta);
  assert.deepEqual(lerLoja(db), { dados: 'RUA EXEMPLO 1', garantia: '90 dias\nGuarde a OS' });
  gravarConfig(db, 'loja', { dados: '', garantia: 'Outra' });
  assert.deepEqual(lerLoja(db), { dados: '', garantia: 'Outra' });
});

test('estoque: cadastrar, corrigir e retirar produto', t => {
  const { rotas, buscar } = montar(t);
  const p = rotas['POST /api/estoque']({ corpo: { nome: 'Cabo', grupo: 'cabos', preco: '25,50', estoque: '7', minimo: '2' } });
  assert.deepEqual([p.codigo, p.grupo, p.preco, p.estoque], [5001, 'Cabos', 2550, 7]);
  assert.throws(() => rotas['POST /api/estoque']({ corpo: { nome: '' } }), /nome/);
  assert.equal(rotas['PUT /api/estoque/:id']({ id: p.id, corpo: { nome: 'Cabo USB', preco: '30' } }).estoque, 7);
  rotas['DELETE /api/estoque/:id']({ id: p.id });
  assert.equal(buscar('GET /api/estoque').lista.length, 0);
  rotas['POST /api/estoque/:id/voltar']({ id: p.id });
  assert.equal(buscar('GET /api/estoque', 'q=usb').lista.length, 1);
});

test('categorias: grupo e marca saem do nome, mesmo com erro de digitação', () => {
  for (const [nome, grupo, marca, escrita] of [
    ['PELICCULA 3D A54', 'Películas', 'Samsung'], ['CAPATRANS 14 PRO MAX', 'Capas', 'Apple'], ['CAPA PARA CHUVA', 'Variedades', ''], ['FRONTAL G84 OLED', 'Telas', 'Motorola'],
    ['SUPORTE DE CAPACETE PARA MOTO', 'Suportes', ''], ['CABO KAIDI TIPO C', 'Cabos', 'Kaidi'], ['CARREGADOR H´MASTON V8', 'Carregadores e fontes', "H'maston"], ['BATERIA 9V', 'Pilhas', ''],
    ['CARREGADOR PORTATIL KAIDI', 'Power banks', 'Kaidi'], ['CAPA CASE NOTE 12S', 'Capas', 'Xiaomi', 'IOS'], ['SUPORTE MESA', 'Suportes', '', 'SAMSUNG'], ['DOC DE CARGA MOTO E7', 'Conectores de carga', 'Motorola'], ['CODIGO ORDEM DE SERVIÇO', 'Serviços', ''],
  ]) assert.deepEqual([grupoDe(nome), marcaDe(nome, escrita)], [grupo, marca], nome);
});

test('venda: baixa o estoque, dá troco, entra no faturamento, e cancelar desfaz tudo', t => {
  const { db, rotas } = montar(t), novo = c => rotas['POST /api/estoque']({ corpo: c }), vender = c => rotas['POST /api/vendas']({ corpo: c });
  const capa = novo({ nome: 'Capa', preco: '30', estoque: 3 }), cabo = novo({ nome: 'Cabo', preco: '20', estoque: 1 });
  const tem = p => rotas['GET /api/estoque/:id']({ id: p.id }).estoque, entrou = () => calcularFaturamento(db, { de: Date.now() - 36e5, ate: Date.now() + 36e5 });
  const itens = [{ produto: capa.id, qtd: 2, unitario: 2500 }, { produto: cabo.id, qtd: 1, unitario: 2000 }, { nome: 'Limpeza', qtd: 1, unitario: 1000 }];
  const v = vender({ itens, desconto: 500, pagamentos: [{ forma: 'PIX', valor: 3000 }, { forma: 'Dinheiro', valor: 5000 }], cliente: { nome: 'Beltrano', telefone: '11 90000-0000' } });
  assert.deepEqual([v.valor, v.troco, v.pagamento, v.itens.length], [7500, 500, 'PIX + Dinheiro', 3]);
  assert.deepEqual([tem(capa), tem(cabo), entrou().total], [1, 0, 7500]);
  assert.deepEqual(entrou().formas.map(f => [f.forma, f.total]), [['Dinheiro', 4500], ['PIX', 3000]]);
  assert.equal(db.prepare('SELECT count(*) n FROM clientes').get().n, 1, 'cliente novo entra no cadastro');
  const paga = [{ forma: 'PIX', valor: 6000 }];
  assert.throws(() => vender({ itens: [{ produto: capa.id, qtd: 1, unitario: 3000 }, { produto: capa.id, qtd: 1, unitario: 3000 }], pagamentos: paga }), /só tem 1/, 'soma as linhas repetidas');
  assert.throws(() => vender({ itens: [{ produto: capa.id, qtd: 1, unitario: 7000 }], pagamentos: paga }), /Falta receber/);
  assert.throws(() => vender({ itens: [{ produto: capa.id, qtd: 1, unitario: 3000 }], pagamentos: paga }), /passou do valor/, 'PIX não dá troco');
  assert.throws(() => vender({ itens: [{ produto: capa.id, qtd: -1, unitario: 3000 }], pagamentos: [] }), /Quantidade/);
  assert.throws(() => vender({ itens: [{ produto: capa.id, qtd: 1, unitario: 3000 }], desconto: 3001 }), /desconto/);
  assert.equal(tem(capa), 1, 'venda recusada não mexe em nada');
  rotas['POST /api/vendas/:id/cancelar']({ id: v.id });
  assert.deepEqual([tem(capa), tem(cabo), entrou().total], [3, 1, 0]);
  assert.throws(() => rotas['POST /api/vendas/:id/cancelar']({ id: v.id }), /já foi cancelada/);
  assert.equal(vender({ itens: [{ produto: cabo.id, qtd: 2, unitario: 100 }], pagamentos: [{ forma: 'Dinheiro', valor: 200 }], semEstoque: true }).numero, '000002');
  assert.equal(tem(cabo), -1);
});

test('SMB: importar de novo não toca nas vendas, produtos e clientes criados no app', t => {
  const { pasta, db, rotas, buscar } = montar(t);
  gravar(pasta, base(), 'a');
  importarSmb(db, pasta);
  const meu = rotas['POST /api/estoque']({ corpo: { nome: 'Meu produto', preco: '10', estoque: 5 } });
  const v = rotas['POST /api/vendas']({ corpo: { itens: [{ produto: meu.id, qtd: 1, unitario: 1000 }], pagamentos: [{ forma: 'PIX', valor: 1000 }], cliente: { nome: 'Fulano E.', telefone: '11900000000' } } });
  assert.ok(v.id > 1_000_000);
  gravar(pasta, base(), 'b');
  assert.equal(importarSmb(db, pasta).estoqueMantido, false, 'só mexer em produto que não é do SMB não trava o estoque dele');
  assert.equal(rotas['GET /api/vendas/:id']({ id: v.id }).cliente, 'Fulano E.');
  assert.equal(rotas['GET /api/estoque/:id']({ id: meu.id }).estoque, 4);
  const c = buscar('GET /api/pessoas');
  assert.equal(c.total, 1, 'mesmo telefone é a mesma pessoa');
  assert.equal(rotas['GET /api/pessoas/:id']({ id: c.lista[0].id }).vendas.length, 3);
});

test('peças do conserto baixam o estoque e voltam se forem tiradas', t => {
  const { db, rotas } = montar(t), p = rotas['POST /api/estoque']({ corpo: { nome: 'Tela', estoque: 1 } });
  const id = Number(db.prepare("INSERT INTO tickets (nome, telefone, modelo, criado_em, atualizado_em) VALUES ('A', '5511900000000', 'X', 1, 1)").run().lastInsertRowid);
  const peca = c => rotas['POST /api/tickets/:id/pecas']({ id, corpo: { produto: p.id, ...c } }), lista = () => rotas['GET /api/tickets/:id/pecas']({ id }).map(x => [x.qtd, x.estoque]);
  peca({ qtd: 1 });
  assert.deepEqual(lista(), [[1, 0]]);
  assert.throws(() => peca({ qtd: 1 }), /zerado/);
  peca({ qtd: -1 });
  assert.deepEqual(lista(), []);
  assert.throws(() => peca({ qtd: -1 }), /não está/);
});

test('exportar e importar: planilha, estoque e loja inteira voltam iguais', t => {
  const a = montar(t), b = montar(t);
  gravar(a.pasta, base(), 'a');
  importarSmb(a.db, a.pasta);
  const p = a.rotas['POST /api/estoque']({ corpo: { nome: 'Cabo "2m"; azul', barras: '0789', preco: '1234,50', estoque: 4 } });
  a.rotas['POST /api/vendas']({ corpo: { itens: [{ produto: p.id, qtd: 1, unitario: 500 }], pagamentos: [{ forma: 'PIX', valor: 500 }] } });
  const tudo = m => JSON.stringify(['produtos', 'clientes', 'vendas', 'venda_itens', 'venda_pagamentos'].map(x => m.db.prepare('SELECT * FROM ' + x).all()));
  const lista = m => m.db.prepare('SELECT codigo, barras, nome, grupo, marca, preco, estoque, minimo FROM produtos WHERE servico = 0 ORDER BY codigo').all();
  const importar = (m, texto, confirmado) => m.rotas['POST /api/importar']({ corpo: { texto, confirmado } });
  for (const que of ['planilha', 'estoque']) {
    const x = a.rotas['GET /api/exportar']({ busca: new URLSearchParams('que=' + que) }).conteudo;
    assert.deepEqual([importar(a, x).iguais, importar(a, x).mudam], [3, 0], 'o próprio arquivo não muda nada');
    assert.equal(importar(b, x).novos, que === 'planilha' ? 3 : 0);
    if (que === 'planilha') assert.equal(b.db.prepare('SELECT count(*) n FROM produtos').get().n, 0, 'conferir não grava');
    importar(b, x, true);
    assert.deepEqual(lista(b), lista(a));
  }
  const loja = a.rotas['GET /api/exportar']({ busca: new URLSearchParams('que=loja') }).conteudo;
  assert.equal(importar(b, loja).vendas, 5);
  importar(b, loja, true);
  assert.equal(tudo(b), tudo(a));
  const quebrada = JSON.parse(loja);
  quebrada.dados.venda_itens[0].venda_id = 424242;
  const erro = console.error; console.error = () => {};
  assert.throws(() => importar(b, JSON.stringify(quebrada), true), /defeito/);
  console.error = erro;
  assert.equal(tudo(b), tudo(a), 'arquivo ruim não muda nada');
  assert.throws(() => importar(b, 'Nome;Preço\nCabo;abc'), /Linha 2: preço/);
  assert.throws(() => importar(b, 'x;y\n1;2'), /títulos/);
  assert.throws(() => importar(b, '{"a":'), /defeito/);
  assert.equal(importar(b, 'Código\tQuantidade\n5\t99').quantidades, 1, 'planilha só com código e quantidade');
});
