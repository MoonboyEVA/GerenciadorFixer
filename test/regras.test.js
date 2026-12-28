import test from 'node:test';
import assert from 'node:assert/strict';
import { chaveTelefone, cpfValido, mensagemPromo, mensagemPronto, MODELOS_PADRAO, normalizarTelefone, preencher } from '../server/regras.js';

test('telefone: aceita os formatos comuns e recusa o resto', () => {
  for (const v of ['(11) 98888-7777', '11988887777', '011988887777', '+55 11 98888-7777', '5511988887777', '(11) 8888-7777']) assert.equal(normalizarTelefone(v), '5511988887777');
  assert.equal(normalizarTelefone('(11) 3333-4444'), '551133334444');
  assert.equal(normalizarTelefone('+351 912 345 678'), '351912345678');
  for (const v of ['', '98888-7777', '123', '(01) 98888-7777', null]) assert.equal(normalizarTelefone(v), null);
});
test('telefone: com e sem o nono dígito é o mesmo contato', () => {
  assert.equal(chaveTelefone('5511988887777'), chaveTelefone('551188887777'));
  assert.notEqual(chaveTelefone('5511988887777'), chaveTelefone('5521988887777'));
});
test('cpf', () => {
  assert.ok(cpfValido('529.982.247-25'));
  for (const v of ['529.982.247-24', '111.111.111-11', '123']) assert.ok(!cpfValido(v));
});
test('mensagem com e sem nome', () => {
  assert.match(mensagemPronto(MODELOS_PADRAO, { nome: 'Ana', aparelho: 'iPhone 13' }), /^Olá, Ana! .*seu iPhone 13 já/);
  const sem = mensagemPronto(MODELOS_PADRAO, { nome: '', aparelho: '' });
  assert.match(sem, /^Olá! .*seu aparelho já/);
  assert.equal(preencher('Oi, {nome}! Promo', {}), 'Oi! Promo');
  assert.equal(preencher('{nome}, olha só', {}), 'Olha só');
  assert.equal(preencher('Oi {nome}', { nome: '$& $1' }), 'Oi $& $1');
  assert.match(mensagemPromo('Oi, {nome}!', ''), /^Oi!\n\n.*SAIR/);
});
