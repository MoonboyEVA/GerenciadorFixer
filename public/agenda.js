import { $, $$, api, avisar, folha, fone, h, icone, horaDe, mascarar, perguntar, pintar, quando, sugerir, sugerirCliente, sugerirTexto, tentar } from './util.js';
import { rascunho } from './rascunho.js';
import { campoData } from './data.js';
import { interpretar } from './rapido.js';
import { abrirTicket, formulario as novoTicket, PROBLEMAS } from './tickets.js';

const DIA = 864e5, HORA = 52, DE = 7, ATE = 22; // altura de uma hora em px; horas visíveis
const SERVICOS = ['Troca de tela', 'Troca de bateria', 'Conector de carga', 'Orçamento', 'Retirada'];
const inicioDia = x => new Date(x).setHours(0, 0, 0, 0);
const somar = (x, n) => { const d = new Date(x); d.setDate(d.getDate() + n); return d.getTime(); };
const maiuscula = s => s[0].toUpperCase() + s.slice(1);
const fDia = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }), fMes = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }), fCurto = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
const hhmm = horaDe, SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const porExtenso = x => maiuscula(fDia.format(x));

let dia = inicioDia(Date.now()), modo = localStorage.getItem('agenda') || 'semana', mes = null, raiz = null, dados = { agendamentos: [], prazos: [] };

export const irParaDia = x => { dia = inicioDia(x); mes = null; };
const primeiroDoMes = () => { const d = new Date(mes ?? dia); d.setDate(1); return inicioDia(d); };
const gradeDe = () => { const p = primeiroDoMes(); return somar(p, -new Date(p).getDay()); };

export async function telaAgenda(el) {
  raiz = el;
  pintar(el, h`<div class="pagina agenda">
    <div class="topo"><h1>Agenda</h1>
      <div class="segmentos" data-modo><button data-m="dia" aria-pressed="${modo === 'dia'}">Dia</button><button data-m="semana" aria-pressed="${modo === 'semana'}">Semana</button></div>
      <button class="botao" data-hoje>Hoje</button><button class="botao azul" data-novo title="F4">${icone('mais', 'p')}Agendar</button></div>
    <form class="rapido" data-rapido><label class="busca">${icone('raio', 'p')}<input placeholder="Agendamento rápido: amanhã 14h Ana troca de tela iPhone 13" autocomplete="off" maxlength="200" aria-label="Agendamento rápido"></label><span data-leitura></span></form>
    <div class="duas">
      <div class="coluna"><div class="rola" ><div class="grupo mes" data-mes></div><p class="rotulo" data-dia-titulo></p><div data-lista></div></div></div>
      <div class="coluna quadro"><div class="cabeca" data-cabeca></div><div class="rola" data-rolo><div class="grade" data-grade></div></div></div>
    </div></div>`);
  $('[data-novo]', el).onclick = agendar;
  $('[data-hoje]', el).onclick = () => { irParaDia(Date.now()); carregar(); };
  $('[data-modo]', el).onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    modo = b.dataset.m; localStorage.setItem('agenda', modo);
    $$('[data-m]', el).forEach(x => x.setAttribute('aria-pressed', x === b));
    desenhar();
  };
  $('[data-mes]', el).onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.passo) { const d = new Date(primeiroDoMes()); d.setMonth(d.getMonth() + Number(b.dataset.passo)); mes = d.getTime(); }
    else { dia = Number(b.dataset.d); mes = null; }
    carregar();
  };
  $('[data-lista]', el).onclick = clicar;
  $('[data-cabeca]', el).onclick = clicar;
  campoRapido($('[data-rapido]', el));
  arrastar($('[data-grade]', el));
  await carregar();
  requestAnimationFrame(() => { const r = $('[data-rolo]', el); if (r) r.scrollTop = (Math.min(Math.max(new Date().getHours() - 1, 8), 15) - DE) * HORA - 6; });
}

export const agendar = () => formulario({ inicio: proximoHorario() });
/** Virou o dia com o app aberto: quem estava em hoje continua em hoje. */
export const virouDia = () => { if (dia === somar(inicioDia(Date.now()), -1)) irParaDia(Date.now()); };

function clicar(e) {
  const a = e.target.closest('[data-ag]'), p = e.target.closest('[data-ticket]'), d = e.target.closest('[data-d]');
  if (a) formulario(dados.agendamentos.find(x => x.id === Number(a.dataset.ag)));
  else if (p) abrirTicket(Number(p.dataset.ticket));
  else if (d) { dia = Number(d.dataset.d); mes = null; carregar(); }
}

function proximoHorario() {
  const agora = new Date(), hoje = dia === inicioDia(agora), d = new Date(dia);
  if (hoje && agora.getHours() >= 8) d.setHours(agora.getHours(), agora.getMinutes() < 30 ? 30 : 60, 0, 0); else d.setHours(9);
  return d.getTime();
}

let vez = 0;
async function carregar() {
  const minha = ++vez, g = gradeDe();
  // Um pedido só traz o mês inteiro; trocar de dia não espera mais nada.
  const ini = Math.min(g, somar(dia, -7)), fim = Math.max(somar(g, 42), somar(dia, 8));
  const r = await tentar(() => api(`agenda?de=${ini}&ate=${fim}`));
  if (r && minha === vez) { dados = r; desenhar(); }
}

function desenhar() {
  const g = gradeDe(), p = new Date(primeiroDoMes()), hoje = inicioDia(Date.now()), conta = new Map();
  for (const a of dados.agendamentos) if (a.status !== 'faltou') conta.set(inicioDia(a.inicio), (conta.get(inicioDia(a.inicio)) ?? 0) + 1);
  for (const t of dados.prazos) conta.set(inicioDia(t.previsao), (conta.get(inicioDia(t.previsao)) ?? 0) + 1);
  pintar($('[data-mes]', raiz), h`<div class="mes-topo"><b>${maiuscula(fMes.format(p))}</b>
      <button class="voltar" data-passo="-1" aria-label="Mês anterior">${icone('seta')}</button><button data-passo="1" aria-label="Próximo mês">${icone('seta')}</button></div>
    <div class="dias">${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map(x => h`<span>${x}</span>`)}
    ${Array.from({ length: 42 }, (_, i) => { const d = somar(g, i), n = Math.min(3, conta.get(d) ?? 0);
      return h`<button data-d="${d}" class="${new Date(d).getMonth() !== p.getMonth() && 'fora'} ${d === hoje && 'hoje'}" aria-pressed="${d === dia}" aria-label="${porExtenso(d)}${n ? ', ' + conta.get(d) + ' na agenda' : ''}">${new Date(d).getDate()}<i>${'•'.repeat(n)}</i></button>`; })}</div>`);

  const doDia = [...dados.agendamentos.filter(a => inicioDia(a.inicio) === dia), ...dados.prazos.filter(t => inicioDia(t.previsao) === dia).map(t => ({ ...t, inicio: t.previsao, entrega: true }))].sort((a, b) => a.inicio - b.inicio);
  $('[data-dia-titulo]', raiz).textContent = dia === hoje ? 'Hoje' : porExtenso(dia);
  pintar($('[data-lista]', raiz), h`<div class="grupo">${doDia.length ? doDia.map(a => a.entrega ? h`<button class="item" data-ticket="${a.id}"><b class="hora-item">${hhmm(a.inicio)}</b><span class="meio"><b>${a.modelo}</b><small>${a.nome}</small></span><span class="selo ${a.status !== 'pronto' && a.inicio < Date.now() ? 'falhou' : 'pronto'}">Entrega</span></button>` : h`<button class="item" data-ag="${a.id}"><b class="hora-item">${hhmm(a.inicio)}</b>
      <span class="meio"><b>${a.nome}</b><small>${[a.modelo, a.servico].filter(Boolean).join(' · ') || (a.telefone ? fone(a.telefone) : '')}</small></span>
      ${a.status !== 'marcado' && h`<span class="selo ${a.status === 'chegou' ? 'pronto' : 'falhou'}">${a.status === 'chegou' ? 'Chegou' : 'Faltou'}</span>`}</button>`)
    : h`<div class="item"><small>Nada marcado. Clique num horário para agendar.</small></div>`}</div>`);

  const base = modo === 'dia' ? dia : somar(dia, -new Date(dia).getDay()), dias = Array.from({ length: modo === 'dia' ? 1 : 7 }, (_, i) => somar(base, i));
  const agora = Date.now();
  pintar($('[data-cabeca]', raiz), dias.map(d => h`<div><button data-d="${d}" class="${d === hoje && 'hoje'}">${modo === 'dia' ? porExtenso(d) : h`${SEMANA[new Date(d).getDay()]} <b>${new Date(d).getDate()}</b>`}</button>
    ${dados.prazos.filter(t => inicioDia(t.previsao) === d).map(t => h`<button class="prazo ${t.status !== 'pronto' && t.previsao < agora && 'atrasado'}" data-ticket="${t.id}" title="Prazo de entrega: ${t.modelo}, ${t.nome}, ${hhmm(t.previsao)}">Prazo ${t.modelo}</button>`)}</div>`));
  const gr = $('[data-grade]', raiz);
  gr.style.height = (ATE - DE) * HORA + 'px';
  pintar(gr, h`<div class="horas">${Array.from({ length: ATE - DE }, (_, i) => h`<span>${String(DE + i).padStart(2, '0')}:00</span>`)}</div>
    ${dias.map(d => h`<div class="faixa-dia ${d === hoje && 'hoje'}" data-coluna="${d}">${lado(dados.agendamentos.filter(a => inicioDia(a.inicio) === d)).map(a => h`<button class="evento ${a.status}" data-ag="${a.id}" data-c="${a.c}" data-n="${a.n}">
      <b>${hhmm(a.inicio)} ${a.nome}</b><span>${[a.modelo, a.servico].filter(Boolean).join(' · ')}</span><i class="alca"></i></button>`)}${d === hoje && h`<div class="agora"></div>`}</div>`)}`);
  for (const ev of $$('.evento', gr)) {
    const a = dados.agendamentos.find(x => x.id === Number(ev.dataset.ag)), n = Number(ev.dataset.n);
    posicionar(ev, a.inicio, a.duracao);
    ev.style.left = `calc(${Number(ev.dataset.c) / n * 100}% + 2px)`; ev.style.width = `calc(${100 / n}% - 5px)`;
  }
  marcarAgora();
}

const minutos = x => { const d = new Date(x); return d.getHours() * 60 + d.getMinutes(); };
function posicionar(el, inicio, duracao) {
  // Fora do horário visível, encosta na borda em vez de sumir.
  const topo = Math.min(Math.max(0, (minutos(inicio) - DE * 60) / 60 * HORA), (ATE - DE) * HORA - 24);
  el.style.top = topo + 1 + 'px';
  el.classList.toggle('curta', duracao < 45);
  el.style.height = Math.max(22, Math.min(duracao / 60 * HORA, (ATE - DE) * HORA - topo) - 2) + 'px';
}
export function marcarAgora() {
  const l = raiz?.isConnected !== false && raiz && $('.agora', raiz);
  if (!l) return;
  const y = (minutos(Date.now()) / 60 - DE) * HORA;
  l.hidden = y < 0 || y > (ATE - DE) * HORA;
  l.style.top = y + 'px';
}

/** Horários que se cruzam ficam lado a lado. */
function lado(lista) {
  const r = lista.map(a => ({ ...a, fim: a.inicio + a.duracao * 6e4 }));
  let grupo = [], fimGrupo = 0;
  const fechar = () => { const n = Math.max(0, ...grupo.map(a => a.c)) + 1; grupo.forEach(a => { a.n = n; }); };
  for (const a of r) {
    if (a.inicio >= fimGrupo) { fechar(); grupo = []; fimGrupo = 0; }
    a.c = 0;
    while (grupo.some(b => b.c === a.c && b.fim > a.inicio)) a.c++;
    grupo.push(a);
    fimGrupo = Math.max(fimGrupo, a.fim);
  }
  fechar();
  return r;
}

/* Arrastar muda o horário ou o dia (inclusive soltando no mês); puxar a borda muda a duração; clicar no vazio agenda ali. */
function arrastar(grade) {
  grade.onpointerdown = e => {
    if (e.button) return;
    const ev = e.target.closest('.evento'), col0 = e.target.closest('[data-coluna]');
    if (!col0) return;
    const a = ev && dados.agendamentos.find(x => x.id === Number(ev.dataset.ag)), borda = e.target.classList.contains('alca');
    const x0 = e.clientX, y0 = e.clientY;
    let mexeu = false, inicio = a?.inicio, duracao = a?.duracao, quadro = 0, ultimo = e, alvo = null;
    const passo = () => {
      quadro = 0;
      const delta = Math.round((ultimo.clientY - y0) / HORA * 4) * 15;
      if (borda) duracao = Math.max(15, Math.min(720, a.duracao + delta));
      else {
        const sob = document.elementsFromPoint(ultimo.clientX, ultimo.clientY);
        const noMes = sob.find(x => x.matches('.mes [data-d]')), col = sob.find(x => x.matches('[data-coluna]')) ?? ev.parentElement;
        alvo?.classList.remove('alvo'); alvo = noMes ?? null; alvo?.classList.add('alvo');
        const min = noMes ? minutos(a.inicio) : Math.max(DE * 60, Math.min(ATE * 60 - 15, minutos(a.inicio) + delta));
        inicio = new Date(Number(noMes?.dataset.d ?? col.dataset.coluna)).setHours(0, min, 0, 0);
        if (!noMes && col !== ev.parentElement) col.append(ev);
      }
      posicionar(ev, inicio, duracao);
      $('b', ev).textContent = `${hhmm(inicio)} ${a.nome}`;
    };
    const mover = m => {
      if (!a || (!mexeu && Math.hypot(m.clientX - x0, m.clientY - y0) < 5)) return;
      if (!mexeu) { mexeu = true; ev.classList.add('movendo'); }
      ultimo = m;
      quadro ||= requestAnimationFrame(passo);
    };
    const parar = () => { removeEventListener('pointermove', mover); removeEventListener('pointerup', soltar); removeEventListener('pointercancel', cancelar); cancelAnimationFrame(quadro); alvo?.classList.remove('alvo'); };
    const cancelar = () => { parar(); if (mexeu) desenhar(); };
    const soltar = async m => {
      if (mexeu) { ultimo = m; passo(); }
      parar();
      if (!a) {
        if (Math.hypot(m.clientX - x0, m.clientY - y0) > 5) return;
        const min = Math.floor((y0 - col0.getBoundingClientRect().top) / HORA * 2) * 30 + DE * 60;
        return formulario({ inicio: new Date(Number(col0.dataset.coluna)).setHours(0, min, 0, 0) });
      }
      if (!mexeu) return formulario(a);
      if (inicio !== a.inicio || duracao !== a.duracao) {
        const antes = { inicio: a.inicio, duracao: a.duracao };
        const novo = await tentar(() => api('agenda/' + a.id, { inicio, duracao }, 'PUT'));
        if (novo) avisar(borda ? `Duração: ${duracao} min` : `${a.nome}: ${quandoFuturo(inicio)}`, false, { texto: 'Desfazer', fn: () => tentar(async () => { await api('agenda/' + a.id, antes, 'PUT'); carregar(); }) });
      }
      carregar();
    };
    addEventListener('pointermove', mover); addEventListener('pointerup', soltar); addEventListener('pointercancel', cancelar);
  };
  // Pelo teclado, Enter no agendamento abre a ficha dele.
  grade.onkeydown = e => { if (e.key === 'Enter' && e.target.closest('[data-ag]')) { e.preventDefault(); clicar(e); } };
}
const quandoFuturo = x => `${fCurto.format(x)} às ${hhmm(x)}`;

function campoRapido(f) {
  const campo = $('input', f), leitura = $('[data-leitura]', f);
  campo.oninput = () => {
    const r = interpretar(campo.value);
    leitura.textContent = !campo.value.trim() ? '' : [r.inicio ? quandoFuturo(r.inicio) : r.dia ? 'Falta a hora' : 'Falta o dia e a hora', r.nome || 'Falta o nome', r.modelo, r.servico, r.telefone].filter(Boolean).join('  ·  ');
  };
  // Completa só a palavra do fim da frase; o resto fica como foi escrito.
  sugerir(campo, async q => (await api('completar?tipo=frase&q=' + encodeURIComponent(q))).map(c => ({ ...c, titulo: c.texto, detalhe: c.tipo })), c => { campo.value = campo.value.slice(0, campo.value.length - c.tira) + c.texto + ' '; campo.oninput(); });
  f.onsubmit = async e => {
    e.preventDefault();
    if (!campo.value.trim()) return;
    const r = interpretar(campo.value);
    const novo = { inicio: r.inicio ?? (r.dia ? r.dia.getTime() + 9 * 36e5 : proximoHorario()), duracao: 30, nome: r.nome, telefone: r.telefone, modelo: r.modelo, servico: r.servico };
    const limpar = () => { campo.value = ''; campo.oninput(); };
    // Faltou algo importante: abre a ficha já preenchida em vez de adivinhar.
    if (!r.inicio || !r.nome) return formulario(novo, limpar);
    const a = await tentar(() => api('agenda', novo));
    if (!a) return;
    limpar(); irParaDia(a.inicio); carregar();
    avisar(`${a.nome}: ${quandoFuturo(a.inicio)}`, false, { texto: 'Desfazer', fn: () => tentar(async () => { await api('agenda/' + a.id, {}, 'DELETE'); carregar(); }) });
  };
}

export function formulario(a = {}, aoCriar) {
  let duracao = a.duracao ?? 30;
  const durs = [...new Set([15, 30, 60, 90, 120, duracao])].sort((x, y) => x - y);
  const d = folha(h`<form novalidate>
    <div class="barra"><button type="button" class="link" data-fechar>Cancelar</button><h2>${a.id ? 'Agendamento' : 'Novo agendamento'}</h2><button class="link forte">Salvar</button></div>
    <div class="conteudo"><p class="erro" role="alert"></p>
      ${a.id && h`<div class="acoes">
        ${a.ticket_id ? h`<button type="button" class="botao" data-ver-ticket>Ver ticket</button>` : h`<button type="button" class="botao verde" data-chegou>Chegou, abrir ticket</button>`}
        <button type="button" class="botao" data-lembrar>${a.lembrado_em ? 'Lembrar de novo' : 'Lembrar no WhatsApp'}</button>
        ${!a.ticket_id && h`<button type="button" class="botao" data-faltou>${a.status === 'faltou' ? 'Desmarcar falta' : 'Faltou'}</button>`}
        <button type="button" class="botao perigo" data-excluir>Excluir</button></div>
        ${a.lembrado_em && h`<p class="nota nota-acoes">Lembrete enviado ${quando(a.lembrado_em)}</p>`}`}
      ${!a.id && h`<div class="segmentos tipo" data-tipo><button type="button" aria-pressed="true">Agendamento</button><button type="button" aria-pressed="false" data-virar-ticket>Ticket com entrega neste dia</button></div>`}
      <div class="grupo">
        <label class="item">Nome<input name="nome" value="${a.nome}" placeholder="Nome do cliente" autocomplete="off" maxlength="120" ${!a.nome && 'autofocus'}></label>
        <label class="item">Telefone<input name="telefone" value="${a.telefone && (a.id ? fone(a.telefone) : a.telefone)}" placeholder="Opcional" inputmode="tel" autocomplete="off"></label>
        <label class="item">Aparelho<input name="modelo" value="${a.modelo}" placeholder="Opcional" maxlength="120" autocomplete="off"></label>
      </div>
      <div class="grupo">
        <div data-quando></div>
        <div class="item">Duração<div class="segmentos curto direita" data-duracao>${durs.map(n => h`<button type="button" data-min="${n}" aria-pressed="${n === duracao}">${n < 60 || n % 30 ? n + ' min' : String(n / 60).replace('.5', 'h30') + (n % 60 ? '' : 'h')}</button>`)}</div></div>
      </div>
      <p class="nota nota-apos conflito" data-conflito></p>
      <p class="rotulo">Serviço</p>
      <div class="fichas" data-servicos>${SERVICOS.map(s => h`<button type="button" aria-pressed="${s === a.servico}">${s}</button>`)}</div>
      <div class="grupo"><label class="item">Outro<input name="servico" value="${a.servico}" placeholder="Opcional" maxlength="120" autocomplete="off"></label></div>
      <p class="rotulo">Observação (opcional)</p>
      <div class="grupo"><textarea class="texto baixo" name="observacao" maxlength="1000">${a.observacao}</textarea></div>
    </div></form>`);
  const f = $('form', d);
  mascarar(f.telefone, 'fone');
  for (const c of [f.nome, f.telefone]) sugerirCliente(c, x => { f.nome.value = x.nome; f.telefone.value = fone(x.telefone); f.modelo.focus(); });
  sugerirTexto(f.modelo, 'modelo');
  let espera;
  const quandoCampo = campoData($('[data-quando]', d), { rotulo: 'Dia e hora', valor: a.inicio ?? null, hora: [9, 0], aoMudar: () => { clearTimeout(espera); espera = setTimeout(conferir, 200); } });
  const inicio = () => quandoCampo.valor;
  const conferir = async () => {
    const i = inicio(), aviso = $('[data-conflito]', d);
    aviso.textContent = '';
    if (!i) return;
    const r = await tentar(() => api(`agenda?de=${inicioDia(i)}&ate=${inicioDia(i) + DIA}`));
    const bate = r?.agendamentos.find(x => x.id !== a.id && x.status === 'marcado' && x.inicio < i + duracao * 6e4 && x.inicio + x.duracao * 6e4 > i);
    if (i === inicio()) aviso.textContent = bate ? `${bate.nome} já está às ${hhmm(bate.inicio)}. Dá para marcar mesmo assim.` : '';
  };
  $('[data-duracao]', d).onclick = e => { const b = e.target.closest('button'); if (b) { duracao = Number(b.dataset.min); $$('[data-min]', d).forEach(x => x.setAttribute('aria-pressed', x === b)); conferir(); } };
  sugerirTexto(f.servico, 'servico', () => marcarServico());
  const marcarServico = () => $$('[data-servicos] button', d).forEach(b => b.setAttribute('aria-pressed', b.textContent === f.servico.value));
  $('[data-servicos]', d).onclick = e => { const b = e.target.closest('button'); if (b) { f.servico.value = f.servico.value === b.textContent ? '' : b.textContent; marcarServico(); } };
  f.oninput = () => { $('.erro', d).textContent = ''; marcarServico(); };

  const ler = () => ({ inicio: inicio(), duracao, nome: f.nome.value, telefone: f.telefone.value, modelo: f.modelo.value, servico: f.servico.value, observacao: f.observacao.value });
  const rasc = !a.id && rascunho(d, 'agendamento', 'Este agendamento', ler, r => formulario(r), a.recuperado);

  const paraTicket = x => {
    const conhecido = PROBLEMAS.find(p => p === x.servico);
    return { nome: x.nome, telefone: x.telefone, modelo: x.modelo, problemas: conhecido ? [conhecido] : [], descricao: [!conhecido && x.servico, x.observacao].filter(Boolean).join('\n') };
  };
  const virar = $('[data-virar-ticket]', d);
  if (virar) virar.onclick = () => { const x = Object.fromEntries(new FormData(f)), previsao = inicio(); rasc.salvo(); d.close(); aoCriar?.(); novoTicket(null, { ...paraTicket(x), previsao }); };

  const salvar = async () => quandoCampo.invalido ? Promise.reject(new Error('Não entendi a data. Exemplo: sexta 14h')) : api(a.id ? 'agenda/' + a.id : 'agenda', ler(), a.id ? 'PUT' : 'POST');
  const fechar = x => { d.close(); if (x) irParaDia(x); if (raiz?.isConnected) carregar(); };
  const erro = e => { $('.erro', d).textContent = e.message; $('.conteudo', d).scrollTop = 0; };
  f.onsubmit = async e => {
    e.preventDefault();
    const b = $('.forte', d);
    b.disabled = true;
    try { const s = await salvar(); if (rasc) rasc.salvo(); aoCriar?.(); fechar(s.inicio); avisar(a.id ? 'Agendamento atualizado' : `${s.nome}: ${quandoFuturo(s.inicio)}`); } catch (x) { erro(x); b.disabled = false; }
  };
  d.addEventListener('click', async e => {
    const b = e.target.closest('button')?.dataset;
    if (!b || !a.id) return;
    if ('verTicket' in b) { d.close(); abrirTicket(a.ticket_id); }
    if ('excluir' in b && await perguntar({ titulo: 'Excluir agendamento?', texto: `${a.nome}, ${quandoFuturo(a.inicio)}`, sim: 'Excluir', perigo: true })) tentar(async () => { await api('agenda/' + a.id, {}, 'DELETE'); fechar(); });
    if ('faltou' in b) tentar(async () => { await api(`agenda/${a.id}/status`, { status: a.status === 'faltou' ? 'marcado' : 'faltou' }); fechar(); });
    // Os dois usam o que está escrito na ficha, mesmo que ainda não tenha sido salvo.
    if ('chegou' in b) try {
      const s = await salvar(); d.close();
      novoTicket(null, { ...paraTicket(s), telefone: s.telefone && fone(s.telefone), agendamentoId: s.id });
    } catch (x) { erro(x); }
    if ('lembrar' in b) try {
      const s = await salvar(), corpo = { tipo: 'lembrete', destinos: [{ agendamentoId: s.id }] }, [p] = await api('previa', corpo);
      if (!await perguntar({ titulo: `Lembrar ${s.nome}?`, texto: `“${p.texto}”`, sim: 'Enviar' })) return;
      await api('enviar', corpo); fechar(); avisar('Lembrete a caminho do WhatsApp');
    } catch (x) { erro(x); }
  });
  conferir();
}
export const recarregarAgenda = () => { if (raiz?.isConnected && $('[data-grade]', raiz) && !$('.movendo', raiz)) return carregar(); };
