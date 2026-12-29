import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { abrirBanco, gravarConfig, lerConfig } from '../server/banco.js';
import { calcularFaturamento } from '../server/faturamento.js';
import { conferirDados } from '../server/conferencia.js';
import { criarModulos, escolherVersao, mudancas } from '../server/modulos.js';
import { criarContatos } from '../server/contatos.js';
import { serveNo } from '../server/modelos.js';
import { criarFila } from '../server/fila.js';
import { criarApp, criarEventos, deMensagem } from '../server/app.js';
import { criarAlarmes } from '../server/alarmes.js';
import { criarConversas } from '../server/conversas.js';
import { criarAnexos } from '../server/anexos.js';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function montar(t) {
  const db = abrirBanco(':memory:'), contatos = criarContatos(db), eventos = criarEventos(), enviados = [];
  const wa = {
    on: true, falha: null, conectado() { return this.on; }, estado: () => ({}),
    async enviar(m) { if (this.falha) throw new Error(this.falha); enviados.push(m); return 'id' + enviados.length; },
    lidas: [], async marcarLidas(l) { this.lidas.push(...l); }, async salvarContato({ telefone, nome }) { contatos.salvar([{ id: telefone + '@s.whatsapp.net', name: nome }]); },
  };
  const fila = criarFila({ db, wa, aoMudar() {}, ritmo: { promo: 1 }, ritmoAviso: 1, espera: 5 });
  const pasta = mkdtempSync(join(tmpdir(), 'fc-'));
  const fora = [];
  let tocou = 0, paradas = 0;
  const alarmes = criarAlarmes({ db, graca: 40, passo: 20, aoTocar: () => tocou++, aoParar: () => paradas++, aoTocarFora: (...x) => fora.push(x) });
  const ligado = { v: true }, inicio = { estado: async () => ({ disponivel: true, ligado: ligado.v }), mudar: async v => { ligado.v = v; } };
  const modulos = { estado: () => ({ situacao: 'Tudo em dia.' }), verificar() {} };
  const recados = [], conversas = criarConversas({ db, contatos, wa, aoMudar() {}, graca: 30, aoAvisarFora: (...x) => recados.push(x) });
  const srv = criarApp({ conversas, modulos, inicio, alarmes, db, contatos, wa, fila, eventos, anexos: criarAnexos({ db, pasta }) });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  t.after(async () => { alarmes.encerrar(); fila.parar(); srv.close(); srv.closeAllConnections(); rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  const url = `http://127.0.0.1:${srv.address().port}/api/`;
  let cookie = '';
  const chamar = async (c, corpo, metodo = corpo ? 'POST' : 'GET') => {
    const r = await fetch(url + c, { method: metodo, headers: { cookie, ...(metodo !== 'GET' && { 'content-type': 'application/json' }) }, body: metodo === 'GET' ? undefined : JSON.stringify(corpo ?? {}) });
    cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return { s: r.status, d: await r.json() };
  };
  const vazia = async () => { for (let i = 0; i < 400 && fila.pendentes(); i++) await new Promise(r => setTimeout(r, 5)); assert.equal(fila.pendentes(), 0); };
  return { conversas, recados, srv, alarmes, fora, paradas: () => paradas, tocou: () => tocou, pasta, cookie: () => cookie, db, contatos, wa, fila, enviados, chamar, vazia, url, porta: srv.address().port, sair: () => { cookie = ''; } };
}
const cliente = { nome: 'Ana Souza', cpf: '529.982.247-25', telefone: '(11) 98888-7777', modelo: 'iPhone 13', problemas: ['Troca de tela'], descricao: '' };

test('acesso: só com o código, com trava depois de 5 erros', async t => {
  const a = await montar(t);
  assert.equal((await a.chamar('tickets')).s, 401);
  assert.equal((await a.chamar('configurar', { pin: '12' })).s, 400);
  assert.equal((await a.chamar('configurar', { pin: '123456' })).s, 200);
  assert.equal((await a.chamar('tickets')).s, 200);
  assert.equal((await a.chamar('configurar', { pin: '000000' })).s, 409);
  a.sair();
  for (let i = 0; i < 5; i++) assert.equal((await a.chamar('entrar', { pin: '000000' })).s, 401);
  assert.equal((await a.chamar('entrar', { pin: '123456' })).s, 429);
});

test('acesso: outros sites e outros endereços são barrados', async t => {
  const a = await montar(t);
  const r = await fetch(a.url + 'configurar', { method: 'POST', headers: { origin: 'http://mal.example', 'content-type': 'application/json' }, body: '{"pin":"123456"}' });
  assert.equal(r.status, 403);
  const status = await new Promise(ok => request({ port: a.porta, host: '127.0.0.1', path: '/api/ping', headers: { host: 'mal.example' } }, x => { x.resume(); ok(x.statusCode); }).end());
  assert.equal(status, 403);
  const fora = await new Promise(ok => request({ port: a.porta, host: '127.0.0.1', path: '/..%5cserver%5capp.js' }, x => { x.resume(); ok(x.statusCode); }).end());
  assert.equal(fora, 404);
});

test('tickets: cria, valida, edita, muda situação e exclui', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  for (const ruim of [{ nome: '' }, { cpf: '111' }, { telefone: '9' }, { modelo: '' }, { problemas: [] }]) assert.equal((await a.chamar('tickets', { ...cliente, ...ruim })).s, 400);
  const { d } = await a.chamar('tickets', cliente);
  assert.deepEqual([d.cpf, d.telefone, d.status, d.problemas], ['52998224725', '5511988887777', 'fila', ['Troca de tela']]);
  assert.equal((await a.chamar('tickets', { ...cliente, cpf: '', problemas: [], descricao: 'cai a ligação' })).s, 200);
  assert.equal((await a.chamar(`tickets/${d.id}`, { ...cliente, modelo: 'iPhone 14' }, 'PUT')).d.modelo, 'iPhone 14');
  assert.equal((await a.chamar(`tickets/${d.id}/status`, { status: 'xx' })).s, 400);
  assert.equal((await a.chamar(`tickets/${d.id}/status`, { status: 'pronto' })).d.status, 'pronto');
  assert.equal((await a.chamar(`tickets/${d.id}`, null, 'DELETE')).s, 200);
  assert.equal((await a.chamar('tickets')).d.lista.length, 1);
});

test('ticket corrigido: o cadastro do cliente é acertado, sem deixar um errado sobrando', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  const pessoas = async () => (await a.chamar('pessoas')).d.lista.map(p => [p.nome, p.telefone]);
  const { d } = await a.chamar('tickets', { ...cliente, nome: 'Ana Sousa', telefone: '11988887770' });
  await a.chamar(`tickets/${d.id}`, cliente, 'PUT');
  assert.deepEqual(await pessoas(), [['Ana Souza', '5511988887777']]);
  // Outro ticket usa o telefone antigo: os dois números são de verdade.
  await a.chamar('tickets', { ...cliente, modelo: 'Moto G' });
  await a.chamar(`tickets/${d.id}`, { ...cliente, telefone: '21977776666' }, 'PUT');
  assert.deepEqual((await pessoas()).map(p => p[1]).sort(), ['5511988887777', '5521977776666']);
  // O número novo já é de outra pessoa: o cadastro dela não muda.
  await a.chamar('tickets', { ...cliente, nome: 'Bruno', telefone: '31966665555' });
  await a.chamar(`tickets/${d.id}`, { ...cliente, telefone: '31966665555' }, 'PUT');
  assert.ok((await pessoas()).some(p => p[0] === 'Bruno' && p[1] === '5531966665555'));
});

test('ticket com peças: baixa o estoque, acerta na correção, devolve ao excluir e avisa quando falta', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  const novo = async (nome, preco, estoque) => (await a.chamar('estoque', { nome, preco, estoque })).d.id;
  const tela = await novo('FRONTAL IPHONE 13 OLED', '200', 1), bateria = await novo('BATERIA IPHONE 13', 'R$ 150,00', 5), tem = async id => (await a.chamar('estoque/' + id)).d.estoque;
  const corpo = { ...cliente, valor: 'R$ 1.207,50', acrescimo: '15', pecas: [{ id: tela, qtd: 1 }, { id: bateria, qtd: 2 }] };
  const { d } = await a.chamar('tickets', corpo);
  assert.deepEqual([d.valor, d.acrescimo, d.pecas.map(p => [p.id, p.qtd, p.preco])], [120750, 15, [[tela, 1, 20000], [bateria, 2, 15000]]]);
  assert.deepEqual([await tem(tela), await tem(bateria)], [0, 3]);
  assert.equal((await a.chamar(`tickets/${d.id}`, corpo, 'PUT')).s, 200, 'salvar de novo com a mesma peça não pede outra');
  assert.equal((await a.chamar('tickets', { ...corpo, modelo: 'Outro' })).s, 409);
  assert.deepEqual([await tem(bateria), (await a.chamar('tickets')).d.lista.length], [3, 1], 'faltou uma peça: nada é gravado');
  const c = (await a.chamar(`tickets/${d.id}`, { ...corpo, acrescimo: '12,5', pecas: [{ id: bateria, qtd: 1 }] }, 'PUT')).d;
  assert.deepEqual([c.acrescimo, c.pecas.length, await tem(tela), await tem(bateria)], [12.5, 1, 1, 4]);
  assert.equal((await a.chamar(`tickets/${d.id}`, cliente, 'PUT')).d.pecas.length, 1, 'quem não manda peças não mexe nelas');
  for (const ruim of [{ acrescimo: '-5' }, { acrescimo: '1001' }, { pecas: [{ id: tela, qtd: 0 }] }, { pecas: 'x' }]) assert.equal((await a.chamar(`tickets/${d.id}`, { ...corpo, ...ruim }, 'PUT')).s, 400);
  await a.chamar(`tickets/${d.id}`, null, 'DELETE');
  assert.equal(await tem(bateria), 5);
  const e = (await a.chamar('tickets', { ...corpo, semEstoque: true, pecas: [{ id: tela, qtd: 2 }] })).d;
  assert.equal(await tem(tela), -1);
  await a.chamar(`tickets/${e.id}/status`, { status: 'entregue' });
  await a.chamar(`tickets/${e.id}`, null, 'DELETE');
  assert.equal(await tem(tela), -1, 'conserto entregue usou a peça de verdade');
  const f = (await a.chamar('tickets', { ...corpo, acrescimo: '', mao_obra: 'R$ 180,00', pecas: [{ id: bateria, qtd: 1 }] })).d;
  assert.deepEqual([f.mao_obra, f.acrescimo], [18000, null]);
  assert.equal((await a.chamar(`tickets/${f.id}`, { ...corpo, mao_obra: 'x' }, 'PUT')).s, 400);
  const [telas] = (await a.chamar('estoque/pecas?modelo=iPhone+13&problema=Troca+de+tela&problema=Botões')).d;
  assert.deepEqual([telas.grupo, telas.servem.map(p => p.id), telas.outras], ['Telas', [tela], []]);
});

test('peças: serve no modelo certo, do jeito que a loja escreve', () => {
  for (const [aparelho, sim, nao] of [
    ['iPhone 13', ['FRONTAL IPHONE 13 OLED'], ['FRONTAL 13 PRO MAX OLED', 'FRONTAL 13C COM ARO', 'FRONTAL REDMI 12 REDMI 13']], ['iPhone 7', ['FRONTAL IPHONE 7G BRANCA'], ['BATERIA IPHONNE 7 PLUS']],
    ['iPhone 12 Pro', ['FRONTAL IPHONE 12-12 PRÓ'], ['FRONTAL IPHONE 12 VIVID']], ['Galaxy A14 5G', ['FRONTAL A14 5G'], ['FRONTAL A14 4G']], ['A03', ['FRONTAL A02S A03S A03'], ['FRONTAL A03 CORE']],
    ['Moto G20', ['FRONTAL G10 G20 G30'], ['FRONTAL MOTO G200']], ['Redmi Note 11S', ['FRONTAL NOTE 11 11S 12S M4 PRO'], []], ['Galaxy A13', ['DOC DE CARGA SAMSUNG A134G'], []], ['Xiaomi 12', [], ['FRONTAL REDMI 12 REDMI 13']], ['Notebook', [], ['FRONTAL A10']],
  ]) { const serve = serveNo(aparelho); for (const p of sim) assert.ok(serve(p), `${aparelho}: ${p}`); for (const p of nao) assert.ok(!serve(p), `${aparelho} não: ${p}`); }
});

test('papel impresso: dados da loja guardados e só com o código', async t => {
  const a = await montar(t);
  assert.equal((await a.chamar('loja')).s, 401);
  await a.chamar('configurar', { pin: '123456' });
  assert.deepEqual((await a.chamar('loja')).d, { dados: '', garantia: '' });
  await a.chamar('loja', { dados: ' Rua A, 1 ', garantia: '90 dias' }, 'PUT');
  assert.deepEqual((await a.chamar('loja')).d, { dados: 'Rua A, 1', garantia: '90 dias' });
});

test('aviso: usa o nome salvo no WhatsApp; sem ele, vai sem nome', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  const { d } = await a.chamar('tickets', cliente);
  // contato salvo sem o nono dígito, do jeito que o WhatsApp costuma guardar
  a.contatos.salvar([{ id: '551188887777@s.whatsapp.net', name: 'Aninha' }]);
  assert.equal((await a.chamar('enviar', { tipo: 'pronto', destinos: [{ ticketId: d.id }, { telefone: '21977776666', aparelho: 'tablet' }] })).d.total, 2);
  await a.vazia();
  assert.match(a.enviados[0].texto, /^Olá, Aninha!.*iPhone 13/);
  assert.match(a.enviados[1].texto, /^Olá! .*tablet/);
  assert.ok((await a.chamar('tickets')).d.lista[0].avisado_em);
  a.fila.confirmar('id1', 0);
  assert.equal((await a.chamar('tickets')).d.lista[0].avisado_em, null);
});

test('aviso: sem conexão não entra na fila; falha aparece e pode repetir', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  const corpo = { tipo: 'pronto', destinos: [{ telefone: '21977776666' }] };
  a.wa.on = false;
  assert.equal((await a.chamar('enviar', corpo)).s, 409);
  a.wa.on = true; a.wa.falha = 'Este número não tem WhatsApp';
  await a.chamar('enviar', corpo); await a.vazia();
  let [e] = (await a.chamar('envios')).d.lista;
  assert.deepEqual([e.status, e.erro], ['falhou', 'Este número não tem WhatsApp']);
  a.wa.falha = null;
  await a.chamar(`envios/${e.id}/repetir`, {}); await a.vazia();
  [e] = (await a.chamar('envios')).d.lista;
  assert.equal(e.status, 'enviado');
});

test('promoção: não repete cliente e respeita quem pediu para sair', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  const jpeg = Buffer.from([0xff, 0xd8, 1, 2]).toString('base64');
  assert.equal((await a.chamar('promocoes', { titulo: 'x', texto: 'y', imagem: 'aGk=' })).s, 400);
  const p = (await a.chamar('promocoes', { titulo: 'Película', texto: 'Oi, {nome}! Desconto', imagem: jpeg, miniatura: jpeg })).d;
  assert.equal(p.tem_imagem, 1);
  await a.chamar('recusas', { telefone: '31966665555', recusou: true });
  const r = await a.chamar('enviar', { tipo: 'promo', promocaoId: p.id, destinos: ['21977776666', '2177776666', '31966665555'].map(telefone => ({ telefone })) });
  assert.equal(r.d.total, 1);
  await a.vazia();
  assert.equal(a.enviados.length, 1);
  assert.ok(a.enviados[0].imagem.length === 4 && /SAIR/.test(a.enviados[0].texto));
});

test('contatos: nome por LID, contato apagado e busca sem acento', () => {
  const c = criarContatos(abrirBanco(':memory:'));
  c.salvar([{ id: '99@lid', name: 'José' }, { id: '5511911112222@s.whatsapp.net', name: 'Bia' }, { id: '1@s.whatsapp.net', notify: 'apelido' }]);
  c.mapear([{ lid: '99@lid', pn: '5521933334444@s.whatsapp.net' }]);
  assert.equal(c.nome('5521933334444'), 'José');
  assert.equal(c.telefoneDe('99:3@lid'), '5521933334444');
  assert.deepEqual(c.buscar('jose').map(x => x.telefone), ['5521933334444']);
  c.atualizar([{ id: '5511911112222@s.whatsapp.net', name: undefined }]);
  c.atualizar([{ id: '99@lid', notify: 'outro' }]);
  assert.deepEqual([c.nome('5511911112222'), c.nome('5521933334444'), c.total()], ['', 'José', 1]);
});

test('fila: o que ficou pela metade não é reenviado sozinho', () => {
  const db = abrirBanco(':memory:');
  db.exec("INSERT INTO envios (tipo, telefone, texto, criado_em) VALUES ('pronto', '1', 'x', 1)");
  const f = criarFila({ db, wa: {}, aoMudar() {} });
  assert.equal(f.pendentes(), 0);
});

test('valor, previsão e busca do ticket', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  const cria = extra => a.chamar('tickets', { ...cliente, ...extra });
  for (const [v, c] of [['150', 15000], ['R$ 1.250,50', 125050], ['1.250', 125000], ['80.5', 8050], ['', null]]) assert.equal((await cria({ valor: v })).d.valor, c);
  assert.equal((await cria({ valor: 'abc' })).s, 400);
  const j = (await cria({ nome: 'José Araújo', modelo: 'Moto G84' })).d;
  const acha = async q => (await a.chamar('tickets?q=' + encodeURIComponent(q))).d.lista.map(x => x.id);
  assert.deepEqual(await acha('araujo moto'), [j.id]);
  assert.deepEqual(await acha(String(j.id)), [j.id]);
  assert.equal((await acha('529.982')).length, 6);
  assert.deepEqual(await acha('%'), []);
  await a.chamar(`tickets/${j.id}/status`, { status: 'entregue' });
  assert.equal((await a.chamar('tickets')).d.lista.length, 5);
  assert.deepEqual(await acha('araujo'), [j.id]);
  assert.deepEqual([(await a.chamar('tickets?limite=2')).d.lista.length, (await a.chamar('tickets?limite=2')).d.mais], [2, true]);
  assert.deepEqual((await a.chamar('sugestoes?q=jose')).d.map(x => x.nome), ['José Araújo']);
});

test('nova previsão: avisa o cliente e guarda no ticket', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  const { d } = await a.chamar('tickets', cliente), previsao = new Date().setHours(23, 0, 0, 0);
  assert.equal((await a.chamar('previa', { tipo: 'previsao', destinos: [{ ticketId: d.id }] })).s, 400);
  assert.match((await a.chamar('previa', { tipo: 'previsao', destinos: [{ ticketId: d.id, previsao }] })).d[0].texto, /iPhone 13: a nova previsão é hoje, às 23:00/);
  assert.equal((await a.chamar(`tickets/${d.id}`)).d.previsao, null);
  await a.chamar('enviar', { tipo: 'previsao', destinos: [{ ticketId: d.id, previsao }] });
  await a.vazia();
  const depois = (await a.chamar(`tickets/${d.id}`)).d;
  assert.deepEqual([depois.previsao, depois.avisado_em], [previsao, null]);
  assert.equal((await a.chamar('modelos', { previsao: 'sem data' }, 'PUT')).s, 400);
  assert.equal((await a.chamar('modelos', { previsao: 'Fica para {prazo}' }, 'PUT')).s, 200);
});

test('agenda: cria, arrasta, lembra, vira ticket e exclui', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  const inicio = new Date().setHours(14, 0, 0, 0), dia = 864e5;
  assert.equal((await a.chamar('agenda', { inicio, duracao: 30, nome: '' })).s, 400);
  const { d } = await a.chamar('agenda', { inicio, duracao: 30, nome: 'Ana', telefone: '11988887777', modelo: 'iPhone 13' });
  assert.equal((await a.chamar('resumo')).d.agenda.length, 1);
  await a.chamar('enviar', { tipo: 'lembrete', destinos: [{ agendamentoId: d.id }] }); await a.vazia();
  assert.match(a.enviados[0].texto, /hoje, às 14:00/);
  const ver = async () => (await a.chamar(`agenda?de=${inicio - dia}&ate=${inicio + 3 * dia}`)).d.agendamentos;
  assert.ok((await ver())[0].lembrado_em);
  const m = (await a.chamar(`agenda/${d.id}`, { inicio: inicio + dia, duracao: 60 }, 'PUT')).d;
  assert.deepEqual([m.inicio, m.duracao, m.nome, m.telefone, m.lembrado_em], [inicio + dia, 60, 'Ana', '5511988887777', null]);
  const tk = (await a.chamar('tickets', { ...cliente, agendamentoId: d.id })).d;
  assert.deepEqual([(await ver())[0].status, (await ver())[0].ticket_id], ['chegou', tk.id]);
  await a.chamar(`tickets/${tk.id}`, null, 'DELETE');
  assert.equal((await ver())[0].ticket_id, null);
  await a.chamar(`agenda/${d.id}`, null, 'DELETE');
  assert.equal((await ver()).length, 0);
});

test('triagem e anexos: guarda, entrega em pedaços e apaga junto com o ticket', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  const { d } = await a.chamar('tickets', cliente);
  const tr = (await a.chamar(`tickets/${d.id}/triagem`, { testes: { Liga: 'ok', Tela: 'defeito', X: 'zz' }, marcas: ['Riscos'], acessorios: ['Chip'] }, 'PUT')).d.triagem;
  assert.deepEqual([tr.testes, tr.marcas, tr.acessorios], [{ Liga: 'ok', Tela: 'defeito' }, ['Riscos'], ['Chip']]);
  const subir = (corpo, cookie = a.cookie()) => fetch(`${a.url}tickets/${d.id}/anexos`, { method: 'POST', headers: { cookie, 'content-type': 'application/octet-stream' }, body: corpo });
  const video = Buffer.concat([Buffer.from([0, 0, 0, 20]), Buffer.from('ftypisom'), Buffer.alloc(5000, 7)]);
  assert.equal((await subir(video, '')).status, 401);
  assert.equal((await subir(Buffer.from('<html>isto nao e foto'))).status, 400);
  assert.equal((await subir(Buffer.alloc(0))).status, 400);
  assert.equal((await subir(Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]))).status, 200);
  const v = await (await subir(video)).json();
  assert.deepEqual([v.tipo, v.tamanho, v.situacao], ['video', video.length, 'fila']);
  assert.deepEqual(readdirSync(join(a.pasta, String(d.id))).map(x => x.split('.')[1]).sort(), ['jpg', 'mp4']);
  const pega = h => fetch(`${a.url}anexos/${v.id}`, { headers: { cookie: a.cookie(), ...h } });
  const p = await pega({ range: 'bytes=4-11' });
  assert.deepEqual([p.status, p.headers.get('content-range'), await p.text()], [206, `bytes 4-11/${video.length}`, 'ftypisom']);
  assert.equal((await pega({ range: 'bytes=99999-' })).status, 416);
  assert.equal((await (await pega({})).arrayBuffer()).byteLength, video.length);
  assert.equal((await fetch(`${a.url}anexos/${v.id}`)).status, 401);
  assert.equal((await a.chamar(`tickets/${d.id}`)).d.anexos.length, 2);
  await a.chamar(`tickets/${d.id}`, null, 'DELETE');
  assert.ok(!existsSync(join(a.pasta, String(d.id))));
  assert.equal(a.db.prepare('SELECT count(*) n FROM anexos').get().n, 0);
});

test('banco da versão anterior é atualizado sem perder tickets, com cópia antes', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'fc-v1-')), v1 = new DatabaseSync(join(pasta, 'fernando-cell.db'));
  v1.exec(`CREATE TABLE tickets (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, cpf TEXT NOT NULL DEFAULT '', telefone TEXT NOT NULL, modelo TEXT NOT NULL,
    problemas TEXT NOT NULL DEFAULT '[]', descricao TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'fila', criado_em INTEGER NOT NULL, atualizado_em INTEGER NOT NULL, avisado_em INTEGER);
    INSERT INTO tickets (nome, telefone, modelo, criado_em, atualizado_em) VALUES ('Zé', '5511988887777', 'Moto', 1, 1)`);
  v1.close();
  for (let i = 0; i < 2; i++) {
    const db = abrirBanco(pasta), l = db.prepare('SELECT nome, busca, valor FROM tickets').all();
    assert.deepEqual([l.length, l[0].nome, l[0].busca.trim(), l[0].valor], [1, 'Zé', 'ze moto  5511988887777', null]);
    db.close();
  }
  assert.ok(existsSync(join(pasta, 'copias', 'antes-da-agenda.db')));
  rmSync(pasta, { recursive: true, force: true });
});

const dormir = ms => new Promise(r => setTimeout(r, ms));

test('alarmes: seguem a agenda e as entregas', async t => {
  const a = await montar(t), min = 60000;
  await a.chamar('configurar', { pin: '123456' });
  const base = Math.ceil(Date.now() / min) * min, inicio = base + 120 * min, ver = () => a.alarmes.lista().map(x => [x.id, x.quando]);
  const ag = (await a.chamar('agenda', { inicio, duracao: 30, nome: 'Ana', modelo: 'iPhone 13' })).d;
  const tk = (await a.chamar('tickets', { ...cliente, previsao: base + 180 * min })).d;
  assert.deepEqual(ver(), [['a' + ag.id, inicio - 10 * min], ['t' + tk.id, base + 120 * min]]);
  await a.chamar(`tickets/${tk.id}/status`, { status: 'pronto' });
  assert.deepEqual(ver().map(x => x[0]), ['a' + ag.id]);
  await a.chamar(`agenda/${ag.id}`, { inicio: base + 5 * min }, 'PUT');
  assert.equal(ver()[0][1], base + 5 * min, 'antecedência já passou: toca na hora');
  await a.chamar('alarmes', { ligado: false, agenda: 10, entrega: 60 }, 'PUT');
  assert.deepEqual(ver(), []);
});

test('alarmes: sem ninguém ver no app, aparece o aviso de fora; visto no app, não', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  await a.chamar('agenda', { inicio: Date.now() + 120, duracao: 30, nome: 'Ana' });
  await dormir(280);
  assert.equal(a.tocou(), 1);
  assert.match(a.fora[0][0], /^Agendamento hoje/);
  assert.equal(a.fora[0][1], 'Ana');
  assert.equal((await a.chamar('alarmes')).d.tocando.length, 1);
  await a.chamar('alarmes/adiar', {});
  assert.equal((await a.chamar('alarmes')).d.tocando.length, 0);
  assert.ok(a.paradas() >= 1, 'responder no app fecha o aviso de fora');
  assert.equal(lerConfig(a.db, 'alarmes_estado').adiados.length, 1, 'o adiamento sobrevive a um desligamento');

  await a.chamar('agenda', { inicio: Date.now() + 100, duracao: 30, nome: 'Beto' });
  while (!(await a.chamar('alarmes')).d.tocando.length) await dormir(5);
  await a.chamar('alarmes/mostrado', {});
  await dormir(90);
  assert.equal(a.fora.length, 1);
});

test('alarmes: o que venceu com o computador desligado toca ao ligar, uma vez só', async () => {
  const db = abrirBanco(':memory:'), H = 36e5, agora = Date.now(), por = db.prepare("INSERT INTO agendamentos (inicio, duracao, nome, criado_em) VALUES (?, 30, ?, 0)");
  por.run(agora - 2 * H, 'Perdido'); por.run(agora - 40 * H, 'Antigo'); por.run(agora + 5 * 60000, 'Daqui a pouco');
  gravarConfig(db, 'alarmes_estado', { vistoAte: agora - 48 * H, adiados: [] });
  const ligar = async () => { const a = criarAlarmes({ db, aoTocar() {}, graca: 5, passo: 5 }); a.iniciar(); await dormir(40); const r = a.estado().tocando; a.encerrar(); return r; };
  const r = await ligar();
  assert.deepEqual(r.map(x => x.texto), ['Perdido', 'Daqui a pouco']);
  assert.match(r[0].titulo, /^Passou da hora/);
  assert.deepEqual(await ligar(), [], 'não repete depois de reiniciar');
});

test('sugestões: cliente por nome, telefone ou CPF; aparelhos da loja primeiro; frase completa só o fim', async t => {
  const a = await montar(t), pedir = async c => (await a.chamar(c)).d;
  await a.chamar('configurar', { pin: '123456' });
  await a.chamar('tickets', { ...cliente, modelo: 'iPhone 13 Pro Max azul' });
  await a.chamar('agenda', { inicio: Date.now() + 9e7, duracao: 30, nome: 'Bruno Lima', telefone: '(21) 97777-6666' });
  for (const q of ['souz', '(11) 98888', '529.982', '98888-7777']) assert.equal((await pedir('sugestoes?q=' + encodeURIComponent(q)))[0]?.nome, 'Ana Souza', q);
  assert.equal((await pedir('sugestoes?q=brun'))[0].telefone, '5521977776666');
  assert.deepEqual(await pedir('sugestoes?q=(('), []);
  const m = (await pedir('completar?tipo=modelo&q=ip%2013%20p')).map(x => x.texto);
  assert.equal(m[0], 'iPhone 13 Pro Max azul');
  assert.ok(m.includes('iPhone 13 Pro'));
  assert.ok((await pedir('completar?tipo=servico&q=bat')).some(x => x.texto === 'Troca de bateria'));
  const frase = 'amanhã 14h Ana troca de tela  gal a54', [f] = await pedir('completar?tipo=frase&q=' + encodeURIComponent(frase));
  assert.equal(frase.slice(0, -f.tira) + f.texto, 'amanhã 14h Ana troca de tela  Galaxy A54');
  assert.deepEqual(await pedir('completar?tipo=frase&q=' + encodeURIComponent('amanhã ')), []);
});

test('rascunho fica guardado, exige código e some depois', async t => {
  const a = await montar(t);
  assert.equal((await a.chamar('rascunhos')).s, 401);
  await a.chamar('configurar', { pin: '123456' });
  assert.equal((await a.chamar('rascunhos', { tipo: 'pin', dados: {} }, 'PUT')).s, 400);
  await a.chamar('rascunhos', { tipo: 'ticket', dados: { nome: 'Ana' } }, 'PUT');
  assert.deepEqual((await a.chamar('rascunhos')).d, { ticket: { nome: 'Ana' }, agendamento: null });
  await a.chamar('rascunhos', { tipo: 'ticket', dados: null }, 'PUT');
  assert.equal((await a.chamar('rascunhos')).d.ticket, null);
});

test('ao fechar, alterações novas são recusadas e a leitura continua', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  assert.equal(await a.srv.pausar(), true);
  assert.equal((await a.chamar('tickets', cliente)).s, 503);
  assert.equal((await a.chamar('tickets')).s, 200);
});

test('conferência: cópia igual aos dados, foto perdida avisada, defeito não passa', async t => {
  const pasta = mkdtempSync(join(tmpdir(), 'fc-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }));
  const db = abrirBanco(pasta);
  db.prepare("INSERT INTO tickets (nome, telefone, modelo, criado_em, atualizado_em) VALUES ('Ana', '1', 'x', 1, 1)").run();
  db.prepare("INSERT INTO anexos (ticket_id, arquivo, tipo, mime, tamanho, situacao, criado_em) VALUES (1, 'nao-existe.jpg', 'foto', 'image/jpeg', 1, 'entrada', 1)").run();
  const r = conferirDados({ db, pasta });
  assert.deepEqual([r.ok, r.sem_arquivo], [true, 1]);
  const copia = new DatabaseSync(join(pasta, 'copias', 'ultima.db'), { readOnly: true });
  assert.equal(copia.prepare('SELECT nome FROM tickets').get().nome, 'Ana');
  copia.close();
  rmSync(join(pasta, 'copias'), { recursive: true });
  writeFileSync(join(pasta, 'copias'), ''); // a cópia não tem onde ser feita
  const ruim = conferirDados({ db, pasta });
  assert.equal(ruim.ok, false);
  assert.ok(ruim.motivo);
  db.close();
});

test('atualização: só versões testadas pelo tempo, da mesma linha, e com volta automática', async t => {
  const D = 864e5, em = d => new Date(Date.now() - d * D).toISOString();
  const datas = { created: em(99), '7.3.1': em(30), '7.3.2': em(10), '7.4.0-rc.1': em(9), '7.4.0': em(1), '8.0.0': em(20) };
  assert.equal(escolherVersao('7.3.1', datas, Date.now() - 3 * D), '7.3.2');
  assert.equal(escolherVersao('7.4.0', datas, Date.now() - 3 * D), '7.4.0', 'nunca volta para trás');
  const trava = o => ({ packages: { '': {}, ...Object.fromEntries(Object.entries(o).map(([k, v]) => ['node_modules/' + k, { version: v }])) } });
  assert.deepEqual(mudancas(trava({ a: '1.0.0', b: '2.0.0' }), trava({ a: '1.0.1', b: '1.9.0' })), { subiu: ['a 1.0.1'], desceu: ['b'] });

  const pasta = mkdtempSync(join(tmpdir(), 'fc-')), db = abrirBanco(':memory:');
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const novo = () => criarModulos({ db, pasta, registrar() {}, executar: async () => { throw new Error('sem internet'); } });
  let m = novo();
  assert.equal(m.devida(), false);
  await m.verificar();
  assert.match(m.estado().situacao, /amanhã/);
  // Uma versão baixada que não carrega: volta para a da instalação sem o usuário perceber.
  mkdirSync(join(pasta, 'modulos', 'x', 'node_modules', 'baileys'), { recursive: true });
  writeFileSync(join(pasta, 'modulos', 'x', 'node_modules', 'baileys', 'package.json'), JSON.stringify({ version: '7.99.0', main: 'quebrado.js' }));
  gravarConfig(db, 'modulos', { ativo: 'x', deps: '{"baileys":"7.99.0"}' });
  m = novo();
  assert.equal(m.estado().versao, '7.99.0');
  assert.equal(typeof (await m.carregar('baileys')).makeWASocket, 'function');
  assert.equal(lerConfig(db, 'modulos').ativo, null);
  assert.equal(lerConfig(db, 'modulos').recusado, '{"baileys":"7.99.0"}');
});

test('entregas atrasadas aparecem no resumo e no filtro', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  const { d } = await a.chamar('tickets', { ...cliente, previsao: Date.now() - 1000 });
  assert.equal((await a.chamar('resumo')).d.atrasados, 1);
  assert.deepEqual((await a.chamar('tickets?filtro=atrasados')).d.lista.map(x => x.id), [d.id]);
  await a.chamar(`tickets/${d.id}/status`, { status: 'pronto' });
  assert.equal((await a.chamar('resumo')).d.atrasados, 0);
});

test('entrada: dois aparelhos viram duas fichas e uma mensagem só, com a previsão de cada um', async t => {
  const a = await montar(t), { modelo, problemas, descricao, ...contato } = cliente;
  await a.chamar('configurar', { pin: '123456' });
  const previsao = new Date(2031, 0, 3, 14).getTime();
  const aparelhos = [{ modelo: 'iPhone 13', problemas: ['Troca de tela'], previsao }, { modelo: 'Galaxy A54', problemas: ['Não liga'], valor: '80' }];
  const ruim = await a.chamar('tickets', { ...contato, avisar: true, aparelhos: [aparelhos[0], { modelo: 'Moto G' }] });
  assert.match(ruim.d.erro, /^Aparelho 2: Marque um problema/);
  assert.equal((await a.chamar('tickets')).d.lista.length, 0, 'ou entram os dois, ou nenhum');

  const { d } = await a.chamar('tickets', { ...contato, avisar: true, aparelhos });
  await a.vazia();
  assert.equal(d.aviso, 'enviando');
  assert.equal(a.enviados.length, 1);
  assert.match(a.enviados[0].texto, /^Olá! Tudo bem\?/);
  assert.ok(a.enviados[0].texto.includes('• iPhone 13, previsão: sexta-feira, 03/01, às 14:00\n• Galaxy A54, previsão: a confirmar'));
  const [um, dois] = await Promise.all(d.ids.map(async id => (await a.chamar('tickets/' + id)).d));
  assert.deepEqual([um.problemas, dois.problemas, dois.valor], [['Troca de tela'], ['Não liga'], 8000]);
  assert.deepEqual([um.nome, um.cpf, um.telefone], [dois.nome, dois.cpf, dois.telefone]);
  assert.deepEqual([um.junto[0].id, dois.junto[0].id], [dois.id, um.id]);
  assert.ok(um.entrada_em && dois.entrada_em);
  a.fila.confirmar('id1', 0);
  assert.equal((await a.chamar('tickets/' + dois.id)).d.entrada_em, null, 'WhatsApp recusou: volta a aparecer como não enviada');

  a.contatos.salvar([{ id: '551188887777@s.whatsapp.net', name: 'Ana' }]);
  assert.match((await a.chamar('previa/entrada', { ...contato, aparelhos })).d.texto, /^Olá, Ana! /);
});

test('entrada: sem WhatsApp o ticket é salvo do mesmo jeito; sem marcar, nada é enviado', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  await a.chamar('tickets', cliente);
  a.wa.on = false;
  const { s, d } = await a.chamar('tickets', { ...cliente, avisar: true });
  assert.deepEqual([s, d.aviso], [200, 'nao-saiu']);
  assert.equal((await a.chamar('tickets')).d.lista.length, 2);
  assert.equal(a.db.prepare('SELECT count(*) n FROM envios').get().n, 0);
  assert.equal((await a.chamar('modelos', { entrada: 'oi' }, 'PUT')).s, 400);
});

const dia = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.setHours(18, 0, 0, 0); };
let nMsg = 0;
const diz = (a, texto, mais) => a.conversas.receber({ telefone: '551188887777', texto, waId: 'w' + ++nMsg, jid: '551188887777@s.whatsapp.net', ...mais });

test('respostas: 1, 2 ou 3 são mensagens comuns e o app não responde sozinho', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  const { d } = await a.chamar('tickets', { ...cliente, avisar: true }); await a.vazia();
  assert.match(a.enviados[0].texto, /• iPhone 13, previsão: a confirmar\n\n.*Caso tenha alguma dúvida, é só chamar a gente por aqui\.$/);
  await dormir(3); diz(a, '3'); diz(a, 'Já ficou pronto?'); await dormir(60);
  assert.equal(a.enviados.length, 1);
  assert.deepEqual(a.recados, [['Ana Souza mandou mensagem', 'Já ficou pronto?\ne mais 1']]);
  assert.equal((await a.chamar('tickets/' + d.id)).d.naoLidas, 2);
  await a.chamar('conversas/5511988887777/enviar', { texto: 'Ficou sim' }); await a.vazia();
  assert.deepEqual((await a.chamar('conversas/551188887777')).d.mensagens.map(x => x.minha), [1, 0, 0, 1]);
});

test('nova previsão para vários aparelhos do mesmo cliente é uma mensagem só', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  const { d } = await a.chamar('tickets', { ...cliente, aparelhos: [cliente, { ...cliente, modelo: 'Moto G' }] });
  await a.chamar('enviar', { tipo: 'previsao', destinos: d.ids.map(ticketId => ({ ticketId, previsao: dia(3) })) }); await a.vazia();
  assert.equal(a.enviados.length, 1);
  assert.match(a.enviados[0].texto, /iPhone 13 e Moto G/);
  for (const id of d.ids) assert.equal((await a.chamar('tickets/' + id)).d.previsao, dia(3));
});

test('respostas: só clientes, sem repetir mensagem, lida nos dois lados, SAIR continua valendo', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  diz(a, 'oi'); assert.equal((await a.chamar('conversas')).d.lista.length, 0, 'quem nunca foi cliente fica só no celular');
  await a.chamar('tickets', cliente);
  diz(a, 'oi', { waId: 'x' }); diz(a, 'oi', { waId: 'x' }); diz(a, '1');
  diz(a, '', { tipo: 'audio' });
  let l = (await a.chamar('conversas')).d;
  assert.deepEqual([l.naoLidas, l.lista[0].nao_lidas, l.lista[0].previa, l.lista[0].nome], [1, 3, 'Áudio', 'Ana Souza']);
  await a.chamar('conversas/551188887777/lida', {});
  assert.deepEqual([(await a.chamar('conversas')).d.naoLidas, a.wa.lidas.length], [0, 3]);
  diz(a, 'e aí?'); diz(a, 'respondi pelo celular', { minha: true });
  l = (await a.chamar('conversas')).d.lista[0];
  assert.deepEqual([l.nao_lidas, l.previa], [0, 'Você: respondi pelo celular']);
  diz(a, 'SAIR');
  assert.equal((await a.chamar('clientes')).d[0].recusou, true);
  await a.chamar('conversas/config', { avisar: false, rapidas: 'Oi\n\nJá volto' }, 'PUT');
  assert.deepEqual((await a.chamar('conversas/config')).d, { avisar: false, rapidas: ['Oi', 'Já volto'] });
});

test('contato: salvar no WhatsApp muda o nome usado nas mensagens', async t => {
  const a = await montar(t);
  await a.chamar('configurar', { pin: '123456' });
  const { d } = await a.chamar('tickets', cliente);
  a.contatos.salvar([{ id: '551188887777@s.whatsapp.net', name: 'Nome antigo' }]);
  assert.equal((await a.chamar('contatos', { nome: '', telefone: '11988887777' })).s, 400);
  assert.equal((await a.chamar('contatos', { nome: 'Ana da Loja', telefone: '11988887777' })).s, 200);
  assert.equal((await a.chamar('tickets/' + d.id)).d.contato, 'Ana da Loja');
  a.wa.on = false;
  assert.equal((await a.chamar('contatos', { nome: 'Ana', telefone: '11988887777' })).s, 409);
  assert.equal((await a.chamar('conversas/5511988887777/enviar', { texto: 'oi' })).s, 409);
});

test('dez aparelhos de uma vez, e a previsão muda para todos os que estão em aberto', async t => {
  const a = await montar(t), aparelhos = Array.from({ length: 10 }, (_, i) => ({ modelo: 'Aparelho ' + i, problemas: ['Botões'] }));
  await a.chamar('configurar', { pin: '123456' });
  assert.equal((await a.chamar('tickets', { ...cliente, aparelhos: [...aparelhos, aparelhos[0]] })).s, 400);
  const { d } = await a.chamar('tickets', { ...cliente, aparelhos });
  assert.equal(d.ids.length, 10);
  await a.chamar(`tickets/${d.ids[1]}/status`, { status: 'pronto' });
  await a.chamar(`tickets/${d.ids[0]}/previsao`, { previsao: dia(2), junto: true });
  const p = await Promise.all(d.ids.map(async id => (await a.chamar('tickets/' + id)).d.previsao));
  assert.deepEqual([p[1], p.filter(x => x === dia(2)).length], [null, 9]);
});

test('faturamento: entra na entrega, sai ao desfazer, e o pagamento adiantado fica', async t => {
  const a = await montar(t), hoje = new Date().setHours(0, 0, 0, 0), amanha = dia(1) - 18 * 36e5;
  await a.chamar('configurar', { pin: '123456' });
  const ver = async (mais = '') => (await a.chamar(`faturamento?de=${hoje}&ate=${amanha}${mais}`)).d, novo = async x => (await a.chamar('tickets', { ...cliente, ...x })).d.id;
  const um = await novo({ valor: '350' }), dois = await novo({ valor: '100', modelo: 'Moto G' }), tres = await novo({});
  assert.deepEqual([(await ver()).total, (await ver()).abertos], [0, { n: 2, total: 45000 }]);
  await a.chamar(`tickets/${um}/status`, { status: 'entregue' });
  assert.deepEqual([(await ver()).total, (await ver()).entradas[0].id, (await ver()).grupos.reduce((s, g) => s + g.total, 0)], [35000, um, 35000]);
  await a.chamar(`tickets/${um}/status`, { status: 'pronto' });
  assert.deepEqual([(await ver()).total, (await ver()).prontos.total], [0, 35000]);
  await a.chamar(`tickets/${um}/status`, { status: 'entregue' });

  assert.equal((await a.chamar(`tickets/${dois}/pagamento`, { recebido: true, valor: '120', em: Date.now() + 864e5 })).s, 400);
  assert.equal((await a.chamar(`tickets/${dois}/pagamento`, { recebido: true, valor: '', em: Date.now() })).s, 400);
  await a.chamar(`tickets/${dois}/pagamento`, { recebido: true, valor: '120', em: Date.now() });
  for (const status of ['entregue', 'conserto']) await a.chamar(`tickets/${dois}/status`, { status });
  const v = await ver('&ordem=maior');
  assert.deepEqual([v.total, v.n, v.entradas.map(e => e.id)], [47000, 2, [um, dois]], 'pago adiantado não some quando a situação muda');

  await a.chamar(`tickets/${tres}/status`, { status: 'entregue' });
  assert.deepEqual([(await ver()).n, (await ver()).semValor, (await a.chamar('tickets?filtro=sem-valor')).d.lista[0].id], [2, 1, tres]);
  await a.chamar(`tickets/${tres}`, { ...cliente, valor: '80' }, 'PUT');
  assert.equal((await ver()).total, 55000, 'valor informado depois da entrega também entra');
  await a.chamar(`tickets/${um}`, null, 'DELETE');
  assert.equal((await ver()).total, 20000);
  assert.equal((await a.chamar(`faturamento?de=${amanha}&ate=${hoje}`)).s, 400);
});

test('faturamento: agrupa por hora, dia ou mês e compara com o mesmo ponto do período anterior', () => {
  const db = abrirBanco(':memory:'), d = (...x) => new Date(...x).getTime();
  const por = (em, valor) => db.prepare("INSERT INTO tickets (nome, telefone, modelo, criado_em, atualizado_em, valor, pago_em, status) VALUES ('A', '1', 'B', 1, 1, ?, ?, 'entregue')").run(valor, em);
  por(d(2026, 0, 31, 23, 59), 100); por(d(2026, 1, 1), 200); por(d(2026, 1, 28, 6), 300); por(d(2026, 2, 1), 400); por(d(2026, 0, 5), 50);
  const fev = calcularFaturamento(db, { de: d(2026, 1, 1), ate: d(2026, 2, 1), anterior: d(2026, 0, 1), agora: d(2026, 5, 1) });
  assert.deepEqual([fev.por, fev.total, fev.grupos.length, fev.grupos[0].total, fev.grupos.at(-1).total, fev.anterior.total], ['dia', 500, 28, 200, 300, 150]);
  const andando = calcularFaturamento(db, { de: d(2026, 1, 1), ate: d(2026, 2, 1), anterior: d(2026, 0, 1), agora: d(2026, 1, 10) });
  assert.deepEqual([andando.anterior.total, andando.anterior.parcial], [50, true]);
  const ano = calcularFaturamento(db, { de: d(2026, 0, 1), ate: d(2027, 0, 1) });
  assert.deepEqual([ano.por, ano.grupos.map(g => g.total).slice(0, 4), ano.grupos.length, ano.anterior], ['mes', [150, 500, 400, 0], 12, null]);
  const um = calcularFaturamento(db, { de: d(2026, 1, 28), ate: d(2026, 2, 1) });
  assert.deepEqual([um.por, new Date(um.grupos[0].inicio).getHours(), um.grupos.length, um.total], ['hora', 6, 13, 300]);
});

test('banco com as opções antigas: textos padrão atualizados, os da loja mantidos, entregues entram no faturamento', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'fc-v4-')), arq = join(pasta, 'fernando-cell.db');
  abrirBanco(pasta).close();
  const v4 = new DatabaseSync(arq);
  v4.exec(`DROP TABLE venda_itens; DROP TABLE venda_pagamentos; DROP TABLE estoque_mov; DROP TABLE vendas; DROP TABLE produtos; DROP TABLE clientes; DROP TABLE smb_arquivo; ALTER TABLE tickets DROP COLUMN pagamento; ALTER TABLE tickets DROP COLUMN acrescimo; ALTER TABLE tickets DROP COLUMN mao_obra; DROP INDEX tickets_pago; ALTER TABLE tickets DROP COLUMN pago_em; ALTER TABLE tickets DROP COLUMN pago_auto;
    ALTER TABLE mensagens ADD COLUMN escolha TEXT NOT NULL DEFAULT ''; ALTER TABLE conversas ADD COLUMN pedido TEXT NOT NULL DEFAULT ''; PRAGMA user_version = 4;
    INSERT INTO tickets (nome, telefone, modelo, criado_em, atualizado_em, valor, status) VALUES ('A', '1', 'B', 1, 7, 900, 'entregue'), ('C', '2', 'D', 1, 7, 900, 'pronto')`);
  gravarConfig(v4, 'modelos', { entrada: 'Oi\n{aparelhos}\nQualquer dúvida, é só responder.', previsao: 'Texto da loja {prazo}', respostaOk: 'x' });
  v4.close();
  const db = abrirBanco(pasta);
  assert.deepEqual(lerConfig(db, 'modelos'), { entrada: 'Oi\n{aparelhos}\nCaso tenha alguma dúvida, é só chamar a gente por aqui.', previsao: 'Texto da loja {prazo}' });
  assert.deepEqual(db.prepare('SELECT pago_em FROM tickets').all().map(x => x.pago_em), [7, null]);
  db.close(); rmSync(pasta, { recursive: true, force: true });
});

test('sons: o de mensagem e o do alarme não se misturam', () => {
  assert.ok(deMensagem('ElevenLabs_Soft_chime_new_message_notification,_single_bright_tone.mp3') && deMensagem('Mensagem.wav'));
  assert.ok(!deMensagem('freesound_community-digital-alarm-107256.mp3'));
});
