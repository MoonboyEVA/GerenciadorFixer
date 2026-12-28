import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarWhatsApp } from '../server/whatsapp.js';

function montar(t, { pareado = false, espera = 0 } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), 'fc-')), socks = [], recebidas = [];
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const baileys = {
    generateMessageIDV2: () => 'MEU1',
    async useSqliteAuthState({ dbPath }) { writeFileSync(dbPath, 'x'); await new Promise(r => setTimeout(r, espera)); return { state: { creds: pareado ? { me: {} } : {} }, close() {}, saveCreds() {} }; },
    makeWASocket() { const s = { ev: new EventEmitter(), fim: false, end() { s.fim = true; }, onWhatsApp: async t => [{ jid: t + '@s.whatsapp.net', exists: true }], sendMessage: async (j, c, o) => ({ key: { id: o.messageId } }), contatos: [], async addOrEditContact(...x) { s.contatos.push(x); } }; socks.push(s); return s; },
  };
  const wa = criarWhatsApp({
    pasta, carregar: async n => n === 'baileys' ? baileys : { default: { toDataURL: async q => 'data:' + q } }, buscarTexto() {}, aoMudar() {}, aoStatus() {}, aoReceber: m => recebidas.push(m),
    contatos: { total: () => 0, limpar() {}, salvar() {}, atualizar() {}, mapear() {}, telefoneDe: j => /^\d+@s\.whatsapp\.net$/.test(j ?? '') ? j.split('@')[0] : null, },
  });
  return { wa, socks, recebidas, arquivo: join(pasta, 'whatsapp.db') };
}

test('whatsapp: conectar logo que o app abre não é desfeito pela procura da sessão antiga', async t => {
  const a = montar(t);
  await a.wa.conectar();
  a.socks[0].ev.emit('connection.update', { qr: 'abc' });
  await new Promise(r => setTimeout(r, 5));
  await a.wa.iniciar();
  assert.deepEqual([a.socks.length, a.socks[0].fim, a.wa.estado().qr], [1, false, 'data:abc']);
});

test('whatsapp: clicar em conectar no meio da procura também funciona', async t => {
  const a = montar(t, { espera: 20 });
  writeFileSync(a.arquivo, 'velho');
  const procura = a.wa.iniciar();
  await new Promise(r => setTimeout(r, 5));
  await Promise.all([procura, a.wa.conectar()]);
  assert.deepEqual([a.socks.length, a.socks[0].fim], [1, false]);
});

test('whatsapp: sessão salva reconecta sozinha; sobra de QR não lido é apagada', async t => {
  const a = montar(t, { pareado: true }), b = montar(t);
  writeFileSync(a.arquivo, 'x'); writeFileSync(b.arquivo, 'x');
  await a.wa.iniciar(); await b.wa.iniciar();
  assert.deepEqual([a.socks.length, b.socks.length, existsSync(b.arquivo)], [1, 0, false]);
});

test('whatsapp: entrega as respostas com texto ou mídia e ignora a cópia do que o próprio app mandou', async t => {
  const a = montar(t), de = (id, message, mais = {}) => ({ key: { id, remoteJid: '551188887777@s.whatsapp.net', ...mais }, message, messageTimestamp: 1000 });
  await a.wa.conectar();
  const waId = await a.wa.enviar({ telefone: '5511988887777', texto: 'oi' });
  a.socks[0].ev.emit('messages.upsert', { type: 'append', messages: [
    de(waId, { conversation: 'oi' }, { fromMe: true }),
    de('A', { ephemeralMessage: { message: { extendedTextMessage: { text: '2' } } } }),
    de('B', { imageMessage: { caption: 'quebrou aqui' } }),
    de('C', { audioMessage: {} }),
    de('D', { reactionMessage: { text: '👍' } }), de('E', undefined), de('F', { protocolMessage: {} }),
    de('G', { conversation: 'do celular' }, { fromMe: true }),
    de('H', { conversation: 'desconhecido' }, { remoteJid: '1@lid' }),
    de('I', { conversation: 'lid com número' }, { remoteJid: '1@lid', remoteJidAlt: '5521977776666@s.whatsapp.net' }),
  ] });
  assert.deepEqual(a.recebidas.map(m => [m.waId, m.tipo, m.texto, m.minha, m.telefone]), [
    ['A', 'texto', '2', false, '551188887777'], ['B', 'foto', 'quebrou aqui', false, '551188887777'], ['C', 'audio', '', false, '551188887777'],
    ['G', 'texto', 'do celular', true, '551188887777'], ['I', 'texto', 'lid com número', false, '5521977776666']]);
});

test('whatsapp: contato salvo vai para a agenda do celular', async t => {
  const a = montar(t);
  await a.wa.conectar();
  await a.wa.salvarContato({ telefone: '5511988887777', nome: 'Ana Souza' });
  assert.deepEqual(a.socks[0].contatos, [['5511988887777@s.whatsapp.net', { fullName: 'Ana Souza', firstName: 'Ana', saveOnPrimaryAddressbook: true }]]);
  a.socks[0].addOrEditContact = async () => { throw new Error('App state key not present!'); };
  const erro = console.error; console.error = () => {};
  await assert.rejects(a.wa.salvarContato({ telefone: '5511988887777', nome: 'Ana' }), /espere uns minutos/);
  console.error = erro;
});
