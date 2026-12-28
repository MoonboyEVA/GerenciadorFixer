import { $, h, icone, paraCampo, pintar, semAcento, sugerir } from './util.js';
import { lerDataHora } from './rapido.js';

const fDia = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const doisDigitos = n => String(n).padStart(2, '0');
export const escrever = ms => { if (!ms) return ''; const d = new Date(ms); return `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}/${d.getFullYear()} ${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`; };

function explicar(ms) {
  const d = new Date(ms), dias = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
  const longe = ms < Date.now() ? 'já passou' : dias === 0 ? 'hoje' : dias === 1 ? 'amanhã' : `em ${dias} dias`;
  return `${fDia.format(d).replace(/^./, c => c.toUpperCase())}, às ${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())} (${longe})`;
}

const DIAS = ['hoje', 'amanhã', 'depois de amanhã', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'em 2 dias', 'em 3 dias', 'em 5 dias', 'em 1 semana', 'em 2 semanas'];
/** "sex" sugere sexta 9h, 14h e 18h; "sexta 1" sugere os horários que começam com 1. */
function completarData(t) {
  const q = semAcento(t).trimStart(), r = [];
  for (const d of DIAS) {
    const s = semAcento(d), horas = s.startsWith(q.trim()) ? [9, 14, 18] : q.startsWith(s + ' ') ? [9, 10, 11, 12, 13, 14, 15, 16, 17, 18].filter(n => `${n}h`.startsWith(q.slice(s.length + 1).trim())) : [];
    for (const n of horas) {
      const titulo = `${d} ${n}h`, ms = lerDataHora(titulo);
      if (semAcento(titulo) !== q.trim() && ms > Date.now()) r.push({ titulo, detalhe: escrever(ms) });
    }
  }
  return r.slice(0, 6);
}

/**
 * Data e hora do jeito que for mais rápido: digitando ("30/12 18h", "sexta 14h", "em 3 dias")
 * ou escolhendo no calendário. Mostra embaixo o que entendeu.
 */
export function campoData(el, { rotulo, valor = null, hora = [18, 0], aoMudar = () => {}, opcional = false }) {
  el.classList.add('campo-data');
  pintar(el, h`<div class="item"><label>${rotulo}<input type="text" autocomplete="off" maxlength="60" placeholder="${opcional ? 'Opcional. ' : ''}Ex.: sexta 14h, 30/12 18h" value="${escrever(valor)}"></label>
    <button type="button" class="calendario" aria-label="Escolher no calendário">${icone('agenda')}</button><input type="datetime-local" class="nativo" tabindex="-1" aria-hidden="true"></div><p class="leitura" role="status"></p>`);
  const texto = $('input[type=text]', el), nativo = $('.nativo', el), leitura = $('.leitura', el);
  let atual = valor;
  const contar = () => {
    const ruim = !atual && texto.value.trim();
    leitura.textContent = atual ? explicar(atual) : ruim ? 'Ainda não entendi esta data' : '';
    leitura.classList.toggle('ruim', !!ruim || (!!atual && atual < Date.now()));
  };
  const padrao = () => { if (!atual) return hora; const d = new Date(atual); return [d.getHours(), d.getMinutes()]; };
  let base = padrao(); // quem digita só o dia mantém a hora que já estava
  texto.oninput = () => { atual = lerDataHora(texto.value, { hora: base }); contar(); aoMudar(atual); };
  sugerir(texto, async t => completarData(t), c => { texto.value = c.titulo; texto.oninput(); });
  texto.onblur = () => { if (atual) { texto.value = escrever(atual); base = padrao(); } };
  $('.calendario', el).onclick = () => { nativo.value = paraCampo(atual ?? new Date().setHours(...hora, 0, 0)); nativo.showPicker(); };
  nativo.oninput = () => { if (nativo.value) campo.definir(new Date(nativo.value).getTime()); };
  const campo = {
    get valor() { return atual; },
    get invalido() { return !atual && !!texto.value.trim(); },
    definir(ms) { atual = ms; texto.value = escrever(ms); base = padrao(); contar(); aoMudar(atual); },
  };
  contar();
  return campo;
}
