import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { abrirBanco, gravarConfig, lerConfig } from '../server/banco.js';
import { criarCopia } from '../server/copia.js';

const LA = 'Fernando Cell - copia';
function montar(t) {
  const raiz = mkdtempSync(join(tmpdir(), 'fc-copia-')), pasta = join(raiz, 'loja'), a = join(raiz, 'a'), b = join(raiz, 'b'), db = abrirBanco(pasta), erros = [];
  mkdirSync(a); mkdirSync(b);
  t.after(() => { db.close(); rmSync(raiz, { recursive: true, force: true }); });
  db.prepare("INSERT INTO tickets (id, nome, telefone, modelo, criado_em, atualizado_em) VALUES (1, 'Ana', '1', 'X', 1, 1)").run();
  mkdirSync(join(pasta, 'anexos', '1'), { recursive: true });
  writeFileSync(join(pasta, 'anexos', '1', 'foto.jpg'), 'abc');
  db.prepare("INSERT INTO anexos (ticket_id, arquivo, tipo, mime, tamanho, situacao, criado_em) VALUES (1, 'foto.jpg', 'foto', 'image/jpeg', 3, 'fila', 1)").run();
  return { a, b, raiz, pasta, db, erros, copia: criarCopia({ db, pasta, discos: [a, b, join(raiz, 'nao-existe')], registrar: e => erros.push(e) }) };
}

test('cópia no pendrive: leva dados e fotos, abre de volta e guarda sete dias', async t => {
  const m = montar(t);
  assert.deepEqual((await m.copia.discos()).map(d => d.disco), [m.a, m.b]);
  await m.copia.cuidar();
  assert.equal(readdirSync(m.a).length, 0, 'sem escolher, não escreve em lugar nenhum');
  for (let i = 1; i <= 8; i++) { mkdirSync(join(m.a, LA), { recursive: true }); writeFileSync(join(m.a, LA, `dados-2020-01-0${i}.db`), 'x'); }
  await m.copia.ligar(m.a);
  const copias = readdirSync(join(m.a, LA)).filter(n => n.startsWith('dados-')).sort();
  assert.equal(copias.length, 7);
  const lido = new DatabaseSync(join(m.a, LA, copias.at(-1)), { readOnly: true });
  assert.equal(lido.prepare('SELECT nome FROM tickets').get().nome, 'Ana');
  lido.close();
  assert.equal(readFileSync(join(m.a, LA, 'anexos', '1', 'foto.jpg'), 'utf8'), 'abc');
  assert.equal(readdirSync(m.b).length, 0);
  assert.ok(!existsSync(join(m.pasta, 'copias', 'para-o-pendrive.db')));
  assert.deepEqual([(await m.copia.estado()).presente, m.erros.length], [true, 0]);
});

test('cópia no pendrive: segue o mesmo pendrive em outra letra, nunca um diferente, e avisa o atraso', async t => {
  const m = montar(t);
  await m.copia.ligar(m.a);
  const velha = () => gravarConfig(m.db, 'copia_extra', { ...lerConfig(m.db, 'copia_extra'), em: Date.now() - 9 * 864e5 });
  velha();
  assert.equal(m.copia.atraso(), 9);
  renameSync(join(m.a, LA), join(m.raiz, 'na-gaveta'));
  await m.copia.cuidar();
  assert.deepEqual([readdirSync(m.a).length, readdirSync(m.b).length, (await m.copia.estado()).presente], [0, 0, false]);
  renameSync(join(m.raiz, 'na-gaveta'), join(m.b, LA));
  await m.copia.cuidar();
  assert.deepEqual([m.copia.atraso(), (await m.copia.estado()).presente], [0, true]);
  m.copia.desligar();
  assert.equal((await m.copia.estado()).ligada, false);
  await assert.rejects(m.copia.ligar(join(m.raiz, 'nao-existe')), /conectado/);
});
