import { $, $$, api, avisar, folha, fone, h, horaDe, icone, mascarar, pintar, quando, tentar } from './util.js';
import { estaSolta, recolher, sempreSolta, solta, soltar } from './janela.js';
import { avisoWa, agenda } from './mensagens.js';
import { abrirTicket, formulario, NOMES } from './tickets.js';

const MIDIAS = { foto: 'Foto', video: 'Vídeo', audio: 'Áudio', documento: 'Documento', figurinha: 'Figurinha', local: 'Localização', contato: 'Contato' };
const SITUACAO = { fila: 'na fila', enviando: 'enviando', enviado: 'enviada', entregue: 'entregue', lido: 'lida' };

let raiz = null, atual = null, aberta = null, lista = [], rapidas = [], vez = 0;
const escrevendo = new Map(); // o que ficou digitado em cada conversa

const ir = aba => dispatchEvent(new CustomEvent('ir', { detail: aba }));
export function abrirConversa(telefone) {
  // Já solta, ou configurada para sempre soltar: a janela principal continua onde está.
  if (!solta && (estaSolta() || sempreSolta.valor) && soltar(String(telefone))) return;
  atual = String(telefone);
  ir('conversas');
}
/** Ao abrir, a janela solta já começa na conversa em que se estava. */
export function comecarSolta() { atual = localStorage.getItem('conversas-abrir'); localStorage.removeItem('conversas-abrir'); }
addEventListener('conversas-janela', () => { if (!solta && raiz?.isConnected) ir('conversas'); });
const mesma = (a, b) => a && b && String(a).slice(-8) === String(b).slice(-8) && String(a).slice(0, 4) === String(b).slice(0, 4);

export async function telaConversas(el, wa) {
  raiz = el;
  if (!solta && estaSolta()) {
    aberta = null;
    pintar(el, h`<div class="pagina"><div class="topo"><h1>Conversas</h1></div><div class="vazio">${icone('conversas')}<h2>As conversas estão em outra janela</h2><p>O resto do app continua livre aqui.</p>
      <div class="pes"><button class="botao azul" data-foco>Ir para a janela</button><button class="botao" data-recolher>Trazer de volta</button></div></div></div>`);
    $('[data-foco]', el).onclick = () => soltar();
    $('[data-recolher]', el).onclick = recolher;
    return;
  }
  pintar(el, h`<div class="pagina conversas">
    <div class="topo"><h1>Conversas</h1>${!solta && h`<button class="botao" data-soltar title="As conversas ficam numa janela própria">${icone('soltar', 'p')}Abrir em janela</button>`}<button class="botao" data-contato>${icone('mais', 'p')}Novo contato</button><button class="botao azul" data-nova>Nova conversa</button></div>
    <div class="duas"><div class="coluna"><div class="rola"><div data-wa>${avisoWa(wa)}</div><div data-lista></div></div></div>
      <div class="coluna" data-conversa></div></div></div>`);
  if (!solta) $('[data-soltar]', el).onclick = () => { if (soltar(atual)) ir('conversas'); else avisar('O navegador não deixou abrir a janela', true); };
  $('[data-contato]', el).onclick = () => formContato({}, c => { avisar('Contato salvo no WhatsApp'); mostrar(c.telefone); });
  $('[data-nova]', el).onclick = () => agenda(c => mostrar(c.telefone));
  $('[data-lista]', el).onclick = e => { const b = e.target.closest('[data-tel]'); if (b) mostrar(b.dataset.tel); };
  rapidas = (await api('conversas/config')).rapidas;
  await buscarLista();
  await mostrar(atual);
}

async function buscarLista() {
  lista = (await api('conversas')).lista;
  pintar($('[data-lista]', raiz), lista.length ? h`<div class="grupo">${lista.map(c => h`<button class="item" data-tel="${c.telefone}" aria-current="${mesma(c.telefone, atual)}">
      <span class="meio"><b>${c.nome || fone(c.telefone)}</b><small>${c.previa}</small></span>
      <span class="lado"><small>${quando(c.ultima_em)}</small>${c.nao_lidas > 0 ? h`<i class="conta">${c.nao_lidas}</i>` : ''}</span></button>`)}</div>`
    : h`<p class="nota">Quando um cliente responder, a conversa aparece aqui.</p>`);
}

async function mostrar(telefone) {
  const minha = ++vez, el = $('[data-conversa]', raiz);
  atual = telefone;
  $('.conversas', raiz).classList.toggle('lendo', !!telefone);
  $$('[data-tel]', raiz).forEach(b => b.setAttribute('aria-current', mesma(b.dataset.tel, atual)));
  if (!telefone) { aberta = null; return pintar(el, h`<div class="vazio">${icone('conversas')}<h2>Escolha uma conversa</h2><p>Aqui ficam só as conversas com clientes da loja. O resto do WhatsApp continua no celular.</p></div>`); }
  const c = await api('conversas/' + telefone);
  if (minha !== vez) return;
  aberta = c;
  pintar(el, h`<div data-topo></div><div class="rola conversa-rola" data-mensagens></div>
    <div class="fichas rapidas">${rapidas.map((r, i) => h`<button type="button" data-rapida="${i}" title="${r}">${r}</button>`)}</div>
    <form class="compor"><textarea rows="1" maxlength="4000" placeholder="Mensagem" aria-label="Mensagem">${escrevendo.get(c.chave)}</textarea><button class="redondo enviar" aria-label="Enviar">${icone('enviar')}</button></form>`);
  const campo = $('textarea', el), f = $('form', el);
  const crescer = () => { campo.style.height = 'auto'; campo.style.height = Math.min(140, campo.scrollHeight) + 'px'; };
  campo.oninput = () => { campo.value ? escrevendo.set(c.chave, campo.value) : escrevendo.delete(c.chave); crescer(); };
  campo.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } };
  $('.rapidas', el).onclick = e => { const b = e.target.closest('[data-rapida]'); if (!b) return; campo.value = [campo.value.trim(), rapidas[b.dataset.rapida]].filter(Boolean).join(' '); campo.oninput(); campo.focus(); };
  $('.rapidas', el).addEventListener('wheel', e => { e.currentTarget.scrollLeft += e.deltaY; }, { passive: true });
  f.onsubmit = async e => {
    e.preventDefault();
    const texto = campo.value.trim(), botao = $('.enviar', f);
    if (!texto || botao.disabled) return;
    botao.disabled = true;
    if (await tentar(() => api(`conversas/${c.telefone}/enviar`, { texto }))) { campo.value = ''; escrevendo.delete(c.chave); crescer(); }
    botao.disabled = false;
    campo.focus();
  };
  pintarConversa(true);
  naTela();
}

/** O que só funciona com a tela já montada: rolagem, foco e marcar como lida. */
export function naTela() {
  const campo = raiz?.isConnected && $('.compor textarea', raiz), el = campo && $('[data-mensagens]', raiz);
  if (!campo) return;
  el.scrollTop = el.scrollHeight;
  campo.focus();
  campo.oninput();
  lida();
}

const lida = () => { if (aberta?.nao_lidas && document.hasFocus() && raiz?.isConnected && !$('#app').hidden) api(`conversas/${aberta.telefone}/lida`, {}).catch(() => {}); };
addEventListener('focus', lida);

function pintarConversa(descer) {
  const c = aberta, topo = $('[data-topo]', raiz), el = $('[data-mensagens]', raiz), abertos = c.tickets.filter(t => t.status !== 'entregue');
  const noFim = descer || el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  pintar(topo, h`<div class="ficha-conversa"><button class="redondo voltar so-estreita" data-voltar aria-label="Voltar para a lista">${icone('seta')}</button><div class="meio"><h2>${c.salvo || c.cliente || fone(c.telefone)}</h2>
      <p>${fone(c.telefone)}${c.salvo ? (c.cliente && c.cliente !== c.salvo ? ` · no ticket: ${c.cliente}` : '') : ' · não está salvo no WhatsApp'}</p></div>
      <button class="botao" data-salvar>${c.salvo ? 'Editar contato' : 'Salvar contato'}</button><button class="botao" data-ticket-novo>Novo ticket</button></div>
    ${abertos.length > 0 && h`<div class="fichas aparelhos-conversa">${abertos.map(t => h`<button data-abrir-ticket="${t.id}">${t.modelo}<small>${NOMES[t.status]}</small></button>`)}</div>`}`);
  let dia = '';
  pintar(el, h`<div class="troca">${c.mensagens.length === 0 && h`<p class="data-conversa">Nenhuma mensagem ainda</p>`}${c.mensagens.map(m => {
    const d = new Date(m.em).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }), novo = d !== dia;
    dia = d;
    return h`${novo && h`<p class="data-conversa">${d}</p>`}<div class="balao ${m.minha ? '' : 'dele'}">${m.tipo in MIDIAS && !m.k.startsWith('e') ? h`<em>${MIDIAS[m.tipo]}, veja no celular</em>${m.texto && '\n' + m.texto}` : m.texto}</div>
      <small class="hora-msg ${m.minha ? '' : 'dele'}">${m.status === 'falhou' ? h`<span class="atrasado">${m.erro}</span> <button class="link" data-repetir="${m.id}">Reenviar</button>` : h`${horaDe(m.em)}${m.minha && m.status ? ', ' + SITUACAO[m.status] : ''}`}</small>`;
  })}</div>`);
  if (noFim) el.scrollTop = el.scrollHeight;
  $('[data-voltar]', topo).onclick = () => mostrar(null);
  $('[data-salvar]', topo).onclick = () => formContato({ nome: c.salvo || c.cliente, telefone: c.telefone, editar: !!c.salvo }, () => { avisar('Contato salvo no WhatsApp'); recarregarConversas(); });
  $('[data-ticket-novo]', topo).onclick = () => formulario(null, { nome: c.cliente || c.salvo, telefone: fone(c.telefone) }, c.cliente || c.salvo ? 'modelo' : 'nome');
  $$('[data-abrir-ticket]', topo).forEach(b => { b.onclick = () => abrirTicket(Number(b.dataset.abrirTicket)); });
  el.onclick = e => { const b = e.target.closest('[data-repetir]'); if (b) tentar(() => api(`envios/${b.dataset.repetir}/repetir`, {})); };
}

/** Chegou mensagem ou mudou a situação de um envio: o que está sendo digitado não é tocado. */
export async function recarregarConversas() {
  if (!raiz?.isConnected || !$('[data-lista]', raiz)) return;
  await buscarLista();
  if (!aberta || !atual) return;
  const minha = vez, c = await api('conversas/' + atual);
  if (minha !== vez || !raiz.isConnected) return;
  const novas = c.mensagens.at(-1)?.k !== aberta.mensagens.at(-1)?.k;
  if (novas || JSON.stringify(c) !== JSON.stringify(aberta)) { aberta = c; pintarConversa(false); }
  lida();
}

/** Salva na agenda do WhatsApp, a mesma do celular da loja. */
export function formContato({ nome = '', telefone = '', editar = false }, depois) {
  const d = folha(h`<form novalidate><div class="barra"><button type="button" class="link" data-fechar>Cancelar</button><h2>${editar ? 'Editar contato' : 'Novo contato'}</h2><button class="link forte">Salvar</button></div>
    <div class="conteudo"><p class="erro" role="alert"></p><div class="grupo"><label class="item">Nome<input name="nome" value="${nome}" maxlength="100" autocomplete="off" placeholder="Nome do contato" autofocus></label>
      ${telefone ? h`<div class="item">Telefone<span class="valor">${fone(telefone)}</span></div>` : h`<label class="item">Telefone<input name="telefone" inputmode="tel" autocomplete="off" placeholder="(00) 00000-0000"></label>`}</div>
      <p class="nota nota-apos">Fica salvo na agenda do WhatsApp da loja, e é este nome que aparece nas mensagens.</p></div></form>`, 'folha baixa');
  const f = $('form', d);
  if (f.telefone) mascarar(f.telefone, 'fone');
  f.onsubmit = async e => {
    e.preventDefault();
    const b = $('.forte', d);
    if (b.disabled) return;
    b.disabled = true;
    try { const c = await api('contatos', { nome: f.nome.value, telefone: telefone ? '+' + telefone : f.telefone.value }); d.close(); depois(c); }
    catch (erro) { $('.erro', d).textContent = erro.message; b.disabled = false; }
  };
}

/* ---------- Avisos de mensagem nova ---------- */
let recado = null, some = null;
addEventListener('camada', () => { if (recado) ($$('dialog[open]').at(-1) ?? document.body).append(recado); });

let som = null;
/** O som de mensagem da pasta imagen. Só toca junto com o aviso: com a conversa aberta na frente, não há aviso nem som. */
async function tocar() {
  try {
    if (!som) {
      const r = await fetch('/som-mensagem');
      if (!r.ok) throw 0;
      som = new Audio(URL.createObjectURL(await r.blob()));
    }
    som.currentTime = 0;
    await som.play();
  } catch { som = null; plim(); }
}
/** Reserva para quando não há arquivo de som: dois toques curtos e baixos. */
function plim() {
  try {
    const ctx = new AudioContext();
    [784, 1047].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * .12;
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.18, t + .015); g.gain.exponentialRampToValueAtTime(.001, t + .35);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + .36);
    });
    setTimeout(() => ctx.close(), 900);
  } catch {}
}
const fechar = () => { clearTimeout(some); recado?.remove(); recado = null; };

export async function conferirRecados() {
  const { novas, abrir, naoLidas, fora } = await api('conversas/novas');
  const aba = $('[data-aba=conversas]');
  $('.conta', aba)?.remove();
  if (solta) document.title = (naoLidas ? `(${naoLidas}) ` : '') + 'Conversas · Fernando Cell';
  if (naoLidas) aba.insertAdjacentHTML('beforeend', String(h`<i class="conta" aria-label="${naoLidas} não lidas">${naoLidas}</i>`));
  if (abrir) { api('conversas/mostradas', {}).catch(() => {}); fechar(); if (!$('dialog[open]')) abrirConversa(abrir); return; }
  // Com outra janela na frente, quem avisa é o recado de fora, que aparece por cima dela.
  if (!novas.length || !document.hasFocus() && fora) return;
  // Com duas janelas abertas, a que está em uso tem a vez, e só quem pega o aviso no servidor mostra e toca.
  if (!document.hasFocus()) await new Promise(r => setTimeout(r, 300));
  const { pegas } = await api('conversas/mostradas', {});
  const outras = pegas.filter(n => !(raiz?.isConnected && mesma(n.telefone, atual))), n = outras.at(-1);
  if (!n) return;
  fechar();
  recado = document.createElement('aside');
  recado.className = 'toque recado';
  recado.setAttribute('role', 'status');
  pintar(recado, h`<header>${icone('conversas', 'p')}WhatsApp</header><b>${n.titulo}</b><p>${n.texto}</p>${outras.length > 1 && h`<p>e mais ${outras.length - 1}</p>`}
    <div class="escolhas"><button type="button" class="botao" data-depois>Depois</button><button type="button" class="botao azul" data-abrir>Abrir</button></div>`);
  ($$('dialog[open]').at(-1) ?? document.body).append(recado);
  $('[data-depois]', recado).onclick = fechar;
  $('[data-abrir]', recado).onclick = () => { fechar(); $$('dialog[open]').forEach(d => d.close()); abrirConversa(n.telefone); };
  some = setTimeout(fechar, 10_000);
  tocar();
}
