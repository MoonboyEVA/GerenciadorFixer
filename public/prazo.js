import { campoData } from './data.js';
import { $, $$, api, avisar, folha, h, icone, pintar, tentar } from './util.js';

const as = (dias, hora) => { const d = new Date(); d.setDate(d.getDate() + dias); d.setHours(hora, 0, 0, 0); return d.getTime(); };
const ATALHOS = () => [
  ...(new Date().getHours() < 18 ? [['Hoje, 18h', as(0, 18)]] : []),
  ['Amanhã, 12h', as(1, 12)], ['Amanhã, 18h', as(1, 18)], ['Em 2 dias', as(2, 18)], ['Em 3 dias', as(3, 18)], ['Em 1 semana', as(7, 18)],
];
const atalhosPrazo = () => h`<div class="fichas">${ATALHOS().map(([n, v]) => h`<button type="button" data-prazo="${v}">${n}</button>`)}</div>`;

/** Campo de data com os atalhos embaixo, os dois sempre de acordo. */
export function campoPrazo(el, opcoes) {
  const linha = document.createElement('div'), fichas = document.createElement('div');
  linha.className = 'grupo';
  pintar(fichas, atalhosPrazo());
  el.append(linha, fichas);
  const marcar = v => $$('[data-prazo]', fichas).forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.prazo) === v));
  const campo = campoData(linha, { ...opcoes, aoMudar: v => { marcar(v); opcoes.aoMudar?.(v); } });
  fichas.onclick = e => { const b = e.target.closest('[data-prazo]'); if (b) campo.definir(Number(b.dataset.prazo)); };
  marcar(campo.valor);
  return campo;
}

/** Muda a previsão de um ticket e, se quiser, já avisa o cliente. */
export function mudarPrevisao(t, aoSalvar) {
  const outros = (t.junto ?? []).filter(x => ['fila', 'conserto'].includes(x.status));
  let valor = t.previsao, vez = 0, espera;
  const d = folha(h`<div class="miolo"><div class="barra"><button class="link" data-fechar>Cancelar</button><h2>Previsão do conserto</h2><button class="link forte" data-salvar>Só salvar</button></div>
    <div class="conteudo"><div data-prazo-campo></div>
      ${outros.length > 0 && h`<div class="grupo"><label class="item"><input class="marca" type="checkbox" data-todos ${outros.every(x => x.previsao === t.previsao) && 'checked'}><span class="meio quebra"><b>A mesma para todos os aparelhos</b><small>Muda também: ${outros.map(x => x.modelo).join(', ')}</small></span></label></div>`}
      <div data-previa></div></div>
    <div class="pe"><button class="botao verde largo" data-avisar>${icone('avisos')}Salvar e avisar o cliente</button></div></div>`, 'folha baixa');
  const paraTodos = () => !!$('[data-todos]', d)?.checked;
  const destinos = () => [t, ...(paraTodos() ? outros : [])].map(x => ({ ticketId: x.id, previsao: valor }));
  const mudou = async () => {
    const minha = ++vez;
    $('[data-avisar]', d).disabled = !valor;
    const r = valor ? await tentar(() => api('previa', { tipo: 'previsao', destinos: destinos() })) : [];
    if (r && minha === vez) pintar($('[data-previa]', d), r.map(p => h`<div class="conversa"><span class="para">${p.nome || 'Sem nome salvo no WhatsApp'}</span><div class="balao">${p.texto}</div></div>`));
  };
  const campo = campoPrazo($('[data-prazo-campo]', d), { rotulo: 'Dia e hora', valor, aoMudar: v => { valor = v; clearTimeout(espera); espera = setTimeout(mudou, 150); } });
  if (outros.length) $('[data-todos]', d).onchange = mudou;
  $('[data-salvar]', d).onclick = () => tentar(async () => { if (campo.invalido) throw new Error('Não entendi a data. Exemplo: 30/12 18h'); await api(`tickets/${t.id}/previsao`, { previsao: valor, junto: paraTodos() }); d.close(); avisar('Previsão salva'); aoSalvar(); });
  $('[data-avisar]', d).onclick = () => tentar(async () => {
    await api('enviar', { tipo: 'previsao', destinos: destinos() });
    d.close(); avisar('Previsão salva e aviso a caminho'); aoSalvar();
  });
  mudou();
}
