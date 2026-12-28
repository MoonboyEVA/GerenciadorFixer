import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretar, lerDataHora } from '../public/rapido.js';

const agora = new Date(2026, 11, 28, 10, 0); // segunda-feira
const ler = f => { const r = interpretar(f, agora), d = r.inicio && new Date(r.inicio); return [d ? `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()} ${d.getHours()}:${d.getMinutes()}` : null, r.nome, r.modelo, r.servico]; };

test('agendamento rápido entende o jeito comum de escrever', () => {
  assert.deepEqual(ler('amanhã 14h Ana troca de tela iPhone 13'), ['29/12/2026 14:0', 'Ana', 'iPhone 13', 'Troca de tela']);
  assert.deepEqual(ler('Ana Souza iPhone 13 Pro Max bateria sexta às 9:30'), ['1/1/2027 9:30', 'Ana Souza', 'iPhone 13 Pro Max', 'Bateria']);
  assert.deepEqual(ler('hoje 16h30 João, Galaxy A54 não liga'), ['28/12/2026 16:30', 'João', 'Galaxy A54', 'Não liga']);
  assert.deepEqual(ler('05/01 10h Maria Moto G84'), ['5/1/2027 10:0', 'Maria', 'Moto G84', '']);
  assert.deepEqual(ler('segunda 8h Bia'), ['4/1/2027 8:0', 'Bia', '', '']);
  assert.deepEqual(ler('depois de amanhã meio-dia Caio redmi note 12 orçamento'), ['30/12/2026 12:0', 'Caio', 'redmi note 12', 'Orçamento']);
  assert.deepEqual(ler('9h Duda'), ['29/12/2026 9:0', 'Duda', '', '']);
});
test('agendamento rápido não confunde telefone, data inválida nem nomes parecidos', () => {
  const r = interpretar('amanhã 15h Ana (11) 98888-7777 iPhone 11', agora);
  assert.deepEqual([r.nome, r.telefone, r.modelo, new Date(r.inicio).getHours()], ['Ana', '(11) 98888-7777', 'iPhone 11', 15]);
  assert.equal(interpretar('31/02 10h Ana', agora).dia, null);
  assert.equal(interpretar('amanhã 25h Ana', agora).inicio, null);
  assert.equal(ler('amanhã 10h Tereza Sexto')[1], 'Tereza Sexto');
  assert.equal(ler('amanhã 10h Sabrina Domingos')[1], 'Sabrina Domingos');
  assert.equal(ler('amanhã 10h Estela Quintana')[1], 'Estela Quintana');
});

test('campo de data aceita digitar de vários jeitos', () => {
  const ler = (t, hora) => { const v = lerDataHora(t, { agora, hora }); if (!v) return null; const d = new Date(v); return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const casos = {
    '30/12 18h': '30/12/2026 18:00', '30/12/2026 18:00': '30/12/2026 18:00', '30/12': '30/12/2026 18:00', '30-12-26 9:15': '30/12/2026 9:15', '05.01 às 10': '5/1/2027 10:00',
    '30/12 1430': '30/12/2026 14:30', '3012': '30/12/2026 18:00', '30122026 1800': '30/12/2026 18:00', '1430': '28/12/2026 14:30', 'amanhã': '29/12/2026 18:00', 'Amanhã 14': '29/12/2026 14:00',
    'sexta 14h30': '1/1/2027 14:30', 'sexta-feira às 9': '1/1/2027 9:00', 'em 3 dias': '31/12/2026 18:00', 'em 2 dias às 10h': '30/12/2026 10:00', 'daqui a 2 horas': '28/12/2026 12:00', 'em 1 semana': '4/1/2027 18:00',
    '15 de janeiro 11h': '15/1/2027 11:00', '30 dez': '30/12/2026 18:00', '16h': '28/12/2026 16:00', '8h': '29/12/2026 8:00', 'hoje': '28/12/2026 18:00', 'dia 5 às 14h': '5/1/2027 14:00',
  };
  for (const [t, certo] of Object.entries(casos)) assert.equal(ler(t), certo, t);
  assert.equal(ler('30/12', [9, 0]), '30/12/2026 9:00');
  for (const t of ['', 'abc', '31/02', '30/13', '45', '30/12 25h', 'amanhã Ana', '30 bananas', '99999999']) assert.equal(ler(t), null, t);
});
