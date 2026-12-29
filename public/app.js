import { $, $$, api, avisar, folha, fone, h, horaDe, icone, ligarDinheiro, perguntar, pintar, plural, quando, tentar } from './util.js';
import { cena3d } from './cena.js';
import { abrirAntigo, abrirTicket, buscarTicket, escolhido, filtrarPor, formulario, recarregarTickets, telaTickets } from './tickets.js';
import { agendar, formulario as formularioAgenda, irParaDia, marcarAgora, recarregarAgenda, telaAgenda, virouDia } from './agenda.js';
import { conferirAlarme } from './alarme.js';
import { recarregarFaturamento, telaFaturamento } from './faturamento.js';
import { abrirProduto, recarregarEstoque, telaEstoque } from './estoque.js';
import { abrirCliente, recarregarClientes, telaClientes } from './clientes.js';
import { abrirVenda, finalizarPelaTecla, novaVenda, recarregarVendas, telaVendas } from './vendas.js';
import { dizer, ouvir, sempreSolta, solta, soltar } from './janela.js';
import { abrirConversa, comecarSolta, conferirRecados, naTela, recarregarConversas, telaConversas } from './conversas.js';
import { avisoWa, historico, telaAvisos, telaPromocoes } from './mensagens.js';

const ABAS = { inicio: 'Início', agenda: 'Agenda', tickets: 'Tickets', vendas: 'Vendas', estoque: 'Estoque', clientes: 'Clientes', conversas: 'Conversas', avisos: 'Avisos', promocoes: 'Promoções', faturamento: 'Faturamento' };
let aba = 'inicio', wa = { situacao: 'desconectado' }, folhaAjustes = null;

/* ---------- Bloqueio ---------- */
let modo = 'entrar', digitado = '', primeiro = '', ocupado = false;
pintar($('#teclado'), [1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, 'x'].map(n => n === '' ? h`<span></span>`
  : n === 'x' ? h`<button class="tecla-apagar" data-n="x" aria-label="Apagar">${icone('apagar')}</button>` : h`<button data-n="${n}">${n}</button>`));

function mostrarTrava(m, aviso = '') {
  modo = m; digitado = '';
  if (m === 'criar') primeiro = '';
  $('#app').hidden = true; // antes de fechar as folhas: assim o que estava sendo digitado vira rascunho
  $$('dialog[open]').forEach(d => d.close());
  $('#trava').hidden = false;
  $('#trava-titulo').textContent = { criar: 'Crie um código de 6 números', repetir: 'Digite o código de novo', entrar: 'Digite o código' }[m];
  $('#trava-aviso').textContent = aviso || (m === 'criar' ? 'Só quem souber o código abre o app' : '');
  pontos();
}
const pontos = () => $$('#pontos i').forEach((p, i) => p.classList.toggle('cheio', i < digitado.length));

async function tecla(n) {
  if (ocupado || $('#trava').hidden) return;
  digitado = n === 'x' ? digitado.slice(0, -1) : (digitado + n).slice(0, 6);
  pontos();
  if (digitado.length < 6) return;
  const pin = digitado;
  if (modo === 'criar') { mostrarTrava('repetir'); primeiro = pin; return; }
  ocupado = true;
  try {
    if (modo === 'repetir' && pin !== primeiro) throw new Error('Os códigos não são iguais. Comece de novo.');
    await api(modo === 'repetir' ? 'configurar' : 'entrar', { pin });
    await entrar();
  } catch (e) {
    const p = $('#pontos');
    p.classList.remove('errou'); p.offsetWidth; p.classList.add('errou');
    mostrarTrava(modo === 'repetir' ? 'criar' : 'entrar', e.message);
  } finally { ocupado = false; }
}
$('#teclado').onclick = e => { const b = e.target.closest('[data-n]'); if (b) tecla(b.dataset.n); };
addEventListener('keydown', e => {
  if ($('#trava').hidden || e.ctrlKey || e.altKey) return;
  if (/^\d$/.test(e.key)) tecla(e.key);
  else if (e.key === 'Backspace') tecla('x');
});
ligarDinheiro();
addEventListener('bloquear', () => { if ($('#trava').hidden) mostrarTrava('entrar'); });
// Entrar ou bloquear em uma janela vale para a outra.
ouvir('entrou', async () => { if (!$('#trava').hidden && (await api('sessao')).logado) entrar(false); });
ouvir('bloqueou', () => dispatchEvent(new Event('bloquear')));

async function entrar(contar = true) {
  wa = await api('wa');
  $('#trava').hidden = true;
  $('#app').hidden = false;
  if (contar) dizer('entrou');
  // Alarmes e rascunhos ficam com a janela principal, para nada tocar ou perguntar em dobro.
  if (solta) { comecarSolta(); await ir('conversas'); return tentar(conferirRecados); }
  await ir('inicio');
  tentar(conferirAlarme);
  tentar(conferirRecados);
  tentar(continuarRascunho);
}

async function continuarRascunho() {
  const r = await api('rascunhos');
  for (const [tipo, nome, abrir] of [['ticket', 'um ticket', x => formulario(null, x)], ['agendamento', 'um agendamento', x => formularioAgenda(x)]]) {
    if (!r[tipo]) continue;
    const { nome: cliente, modelo = r[tipo].aparelhos?.map(a => a.modelo).filter(Boolean).slice(0, 3).join(', ') } = r[tipo];
    const sim = await perguntar({ titulo: 'Continuar de onde parou?', texto: `Ficou ${nome} sem salvar${cliente || modelo ? ': ' + [cliente, modelo].filter(Boolean).join(', ') : ''}.`, sim: 'Continuar', nao: 'Descartar', focarSim: true });
    if (sim === null || $('#app').hidden) return; // sem resposta: pergunta de novo na próxima entrada
    if (sim) return abrir({ ...r[tipo], recuperado: true });
    await api('rascunhos', { tipo, dados: null }, 'PUT');
  }
}

/* ---------- Atalhos do teclado ---------- */
addEventListener('keydown', async e => {
  if ($('#app').hidden || e.repeat) return;
  const d = $$('dialog[open]').at(-1);
  if (e.key === 'Enter' && e.ctrlKey && d) { e.preventDefault(); $('form', d)?.requestSubmit(); }
  if (!['F2', 'F3', 'F4', 'F6', 'F9'].includes(e.key) || e.altKey) return;
  e.preventDefault();
  if (d) return;
  if (e.key === 'F2') formulario();
  if (e.key === 'F3') { if (aba !== 'tickets') await ir('tickets'); buscarTicket(); }
  if (e.key === 'F4') agendar();
  if (e.key === 'F6') novaVenda();
  if (e.key === 'F9' && aba === 'vendas') finalizarPelaTecla();
});

/* ---------- Navegação ---------- */
pintar($('#abas'), Object.entries(ABAS).map(([k, n]) => h`<button data-aba="${k}">${icone(k)}${n}</button>`));
$('#abas').onclick = e => { const b = e.target.closest('[data-aba]'); if (b && !(b.dataset.aba === 'conversas' && sempreSolta.valor && soltar())) ir(b.dataset.aba); };
addEventListener('ir', e => ir(e.detail));
for (const [nome, abrir] of Object.entries({ 'ver-produto': abrirProduto, 'ver-cliente': abrirCliente, 'ver-venda': abrirVenda, 'ver-antigo': abrirAntigo, 'ver-ticket': abrirTicket })) addEventListener(nome, e => abrir(e.detail));
if (solta) ouvir('conversa', tel => { if (!$('#app').hidden && !$('dialog[open]')) abrirConversa(tel); });
else ouvir('mostrar', ({ aba: qual, ticket }) => { if ($('#app').hidden || $('dialog[open]')) return; focus(); qual === 'tickets' && ticket ? abrirTicket(ticket) : ir(qual); });

const TELAS = { inicio: telaInicio, agenda: telaAgenda, tickets: telaTickets, conversas: telaConversas, avisos: telaAvisos, promocoes: telaPromocoes, faturamento: telaFaturamento, estoque: telaEstoque, vendas: telaVendas, clientes: telaClientes };
async function ir(nova) {
  if (solta && nova !== 'conversas') {
    if (!opener || opener.closed) return avisar('Abra a janela principal do app para ver isto', true);
    dizer('mostrar', { aba: nova, ticket: escolhido() });
    try { opener.focus(); } catch {}
    return avisar('Aberto na janela principal');
  }
  aba = nova;
  $$('#abas button').forEach(b => b.dataset.aba === nova ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  // Tela montada fora da página: se trocar de aba no meio do carregamento, a antiga não aparece por cima.
  const el = document.createElement('div');
  el.style.height = '100%';
  await tentar(async () => { await TELAS[nova](el, wa); if (aba === nova) $('#tela').replaceChildren(el); });
  if (nova === 'avisos') historico();
  if (nova === 'conversas') naTela();
}
$('#tela').addEventListener('click', e => { if (e.target.closest('[data-ajustes]')) ajustes(); });

/* ---------- Início ---------- */
function engrenagem(dentes, raio, fase) {
  const passo = 2 * Math.PI / dentes, fora = raio + 13, dentro = raio - 13, p = [];
  const ponto = (r, a) => p.push(`${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`);
  for (let i = 0; i < dentes; i++) {
    const a = fase + i * passo;
    ponto(dentro, a - passo * .29); ponto(fora, a - passo * .15); ponto(fora, a + passo * .15); ponto(dentro, a + passo * .29);
  }
  const d = `M${p.join('L')}Z`, t = fora + 8, cubo = raio * .36;
  return h`<svg viewBox="${-t} ${-t} ${2 * t} ${2 * t}">${['halo', 'fio'].map(c => h`<g class="${c}"><path d="${d}"/><circle r="${cubo}"/></g>`)}</svg>`;
}

/** A mesma arte em traço, para computador sem placa de vídeo: 12 e 8 dentes, giro na proporção inversa. */
function cena() {
  const A = { d: 12, r: 132, x: 330, y: 215 }, B = { d: 8, r: 88 }, ang = Math.PI * .36;
  B.x = A.x + Math.cos(ang) * 220; B.y = A.y + Math.sin(ang) * 220;
  const el = document.createElement('div');
  el.className = 'cena';
  el.setAttribute('aria-hidden', 'true');
  pintar(el, h`<div class="roda">${engrenagem(A.d, A.r, ang)}</div><div class="roda menor">${engrenagem(B.d, B.r, ang + Math.PI + Math.PI / B.d)}</div>
    <div class="aparelho"><svg viewBox="0 0 230 440"><rect class="corpo" x="5" y="5" width="220" height="430" rx="38"/>
      ${['halo', 'fio'].map(c => h`<g class="${c}"><rect x="5" y="5" width="220" height="430" rx="38"/><rect x="80" y="22" width="70" height="20" rx="10"/><path d="M84 418h62"/><path class="visto" d="m84 226 22 23 42-49"/></g>`)}</svg></div>`);
  [A, B].forEach((g, i) => {
    const s = $$('.roda', el)[i].style, t = g.r + 21;
    s.width = s.height = 2 * t + 'px'; s.left = g.x - t + 'px'; s.top = g.y - t + 'px'; s.animationDuration = g.d * 4 + 's';
    // Movimento lento não precisa de 60 quadros por segundo: 15 dão o mesmo efeito com bem menos processador.
    s.animationTimingFunction = `steps(${g.d * 4 * 15})`;
  });
  const s = $('.aparelho', el).style;
  s.left = '70px'; s.top = '70px'; s.width = '230px'; s.height = '440px';
  return el;
}

const linhaWa = () => {
  const n = { conectado: 'Conectado', conectando: 'Conectando', qr: 'Aguardando leitura', desconectado: 'Desconectado' }[wa.situacao];
  return h`<button class="item" data-ajustes>WhatsApp<span class="valor"><span class="selo ${wa.situacao === 'conectado' && 'pronto'}">${n}</span></span>${icone('seta', 'p seta')}</button>`;
};

async function telaInicio(el) {
  inicioEm = Date.now();
  const r = await api('resumo'), proximos = r.agenda.filter(a => a.inicio > Date.now() - 36e5).slice(0, 2);
  pintar(el, h`<div class="inicio"><button class="redondo engrenagem-ajustes" data-ajustes aria-label="Ajustes">${icone('ajustes')}</button>
    <div class="painel"><p class="dia"></p><p class="hora"></p>
      <div class="grupo">${[['fila', 'Na fila'], ['conserto', 'Em conserto'], ['pronto', 'Prontos para retirar'], ...(r.atrasados ? [['atrasados', 'Entregas atrasadas']] : [])].map(([k, n]) =>
        h`<button class="item" data-ver="${k}">${n}<span class="valor numero ${k === 'atrasados' && 'atrasado'}">${r[k]}</span>${icone('seta', 'p seta')}</button>`)}</div>
      ${proximos.length > 0 && h`<p class="rotulo">Hoje na agenda</p><div class="grupo hoje-agenda">${proximos.map(a => h`<button class="item" data-dia="${a.inicio}">
        <b class="hora-item">${horaDe(a.inicio)}</b><span class="meio"><b>${a.nome}</b><small>${[a.modelo, a.servico].filter(Boolean).join(' · ')}</small></span></button>`)}</div>`}
      <div class="pes dois"><button class="botao azul largo" data-novo title="F2">Novo ticket</button><button class="botao verde largo" data-vender title="F6">Vender</button></div>
      ${r.copiaAtrasada > 0 && h`<div class="grupo"><button class="item" data-ajustes><span class="atrasado">Conecte o pendrive da cópia</span><span class="valor">${r.copiaAtrasada} dias sem cópia</span>${icone('seta', 'p seta')}</button></div>`}
      <div class="grupo rodape-wa" data-linha-wa>${linhaWa()}</div></div></div>`);
  $('.rodape-wa', el).style.marginTop = '16px';
  $('.inicio', el).append(cena3d() ?? cena());
  $('[data-novo]', el).onclick = () => formulario();
  $('[data-vender]', el).onclick = () => novaVenda();
  $$('[data-ver]', el).forEach(b => { b.onclick = () => { filtrarPor(b.dataset.ver); ir('tickets'); }; });
  $$('[data-dia]', el).forEach(b => { b.onclick = () => { irParaDia(Number(b.dataset.dia)); ir('agenda'); }; });
  hora(el);
}
function hora(el = document) {
  const p = $('.hora', el);
  if (!p) return;
  const d = new Date();
  p.textContent = horaDe(d);
  $('.dia', el).textContent = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, c => c.toUpperCase());
}
// Acorda uma vez por minuto, na virada do relógio.
let diaAtual = new Date().toDateString(), inicioEm = 0;
const renovar = () => { if (!$('#app').hidden && !$('dialog[open]') && ['inicio', 'agenda', 'faturamento'].includes(aba)) ir(aba); };
const minuto = () => {
  hora(); marcarAgora();
  // O app fica aberto por dias: na virada do dia, a tela passa a mostrar o dia novo.
  if (new Date().toDateString() !== diaAtual) { diaAtual = new Date().toDateString(); virouDia(); renovar(); }
  setTimeout(minuto, 60_050 - Date.now() % 60_000);
};
minuto();
// Com outra janela na frente, a animação descansa.
const foco = () => document.body.classList.toggle('sem-foco', !document.hasFocus());
addEventListener('blur', foco); addEventListener('focus', foco);
addEventListener('focus', () => { if (aba === 'inicio' && Date.now() - inicioEm > 5 * 60_000) renovar(); });

/* ---------- Ajustes ---------- */
const TEMPOS = { agenda: [[0, 'Na hora'], [10, '10 min'], [30, '30 min'], [60, '1h']], entrega: [[0, 'Na hora'], [60, '1h'], [180, '3h'], [1440, '1 dia']] };
const simNao = (k, v) => h`<div class="segmentos curto direita" data-al="${k}">${[[1, 'Ligado'], [0, 'Desligado']].map(([x, n]) => h`<button type="button" data-v="${x}" aria-pressed="${!!x === v}">${n}</button>`)}</div>`;
const blocoAlarme = a => h`<div class="grupo">
  <div class="item">Alarme${simNao('ligado', a.config.ligado)}</div>
  ${a.config.ligado && [['agenda', 'Agendamentos, antes'], ['entrega', 'Entregas, antes']].map(([k, n]) => h`<div class="item">${n}<div class="segmentos curto direita" data-al="${k}">${TEMPOS[k].map(([v, t]) => h`<button type="button" data-v="${v}" aria-pressed="${v === a.config[k]}">${t}</button>`)}</div></div>`)}
  <div class="item"><button type="button" class="link" data-al-testar>Testar alarme</button><span class="valor">${a.marcados ? plural(a.marcados, 'alarme marcado', 'alarmes marcados') : 'Nenhum alarme marcado'}</span></div></div>`;

function ligarAlarmes(d, a) {
  const el = $('[data-bloco-alarme]', d);
  el.onclick = e => {
    const b = e.target.closest('button'), k = b?.closest('[data-al]')?.dataset.al;
    if (!b) return;
    if (k) tentar(async () => { await api('alarmes', { ...a.config, [k]: k === 'ligado' ? b.dataset.v === '1' : Number(b.dataset.v) }, 'PUT'); a = await api('alarmes'); pintar(el, blocoAlarme(a)); });
    if ('alTestar' in b.dataset) { avisar('Toca em 5 segundos. Para ver por fora, minimize esta janela.'); tentar(() => api('alarmes/testar', {})); }
  };
}

const blocoComputador = m => h`<div class="grupo">
  ${m.inicio.disponivel && h`<div class="item">Abrir junto com o Windows${simNao('inicio', m.inicio.ligado)}</div>`}
  <div class="item"><span class="meio quebra"><b>Última conferência dos dados</b><small>${!m.conferencia ? 'Acontece sozinha quando o app é encerrado ou o computador desliga.'
    : (m.conferencia.ok ? 'Tudo salvo, ' : 'Não confirmada: ' + m.conferencia.motivo + ' ') + quando(m.conferencia.em) + (m.conferencia.sem_arquivo ? `. ${plural(m.conferencia.sem_arquivo, 'foto ou vídeo não está', 'fotos ou vídeos não estão')} mais na pasta.` : '')}</small></span></div>
  <div class="item"><span class="meio quebra"><b>Atualizações</b><small>${m.modulos.situacao || 'Verificação automática a cada 5 dias.'} ${m.modulos.verificado && `Última: ${quando(m.modulos.verificado)}.`}</small></span>
    <button type="button" class="link" data-verificar ${m.modulos.andando && 'disabled'}>Verificar agora</button></div>
  ${m.guardiao && h`<div class="item"><button type="button" class="link perigo" data-encerrar>Encerrar o programa</button></div>`}</div>`;

async function encerrar() {
  if (!await perguntar({ titulo: 'Encerrar o Fernando Cell?', texto: 'Os alarmes param de tocar até você abrir de novo. Se for só tirar da frente, feche a janela.', sim: 'Encerrar', perigo: true })) return;
  if (await tentar(() => api('encerrar', {}))) avisar('Conferindo os dados e encerrando');
}

const blocoWa = () => ({
  conectado: () => h`<div class="grupo"><div class="item">Número<span class="valor">${wa.numero && fone(wa.numero)}</span></div>
    <div class="item">Nomes na agenda<span class="valor">${wa.contatos}</span></div>
    <div class="item"><button class="link perigo" data-desconectar>Desconectar</button></div></div>`,
  qr: () => h`<div class="grupo qr"><img src="${wa.qr}" alt="QR Code para conectar o WhatsApp"><ol><li>Abra o WhatsApp no celular da loja</li><li>Toque em Dispositivos conectados</li><li>Toque em Conectar dispositivo e aponte para o código</li></ol></div>`,
  conectando: () => h`<div class="grupo"><div class="item">Conectando<span class="valor">${wa.aviso}</span></div></div>`,
  desconectado: () => h`<div class="grupo"><div class="item"><button class="link" data-conectar>Conectar com QR Code</button></div></div>${wa.aviso && h`<p class="nota nota-apos">${wa.aviso}</p>`}`,
}[wa.situacao]());

async function ajustes() {
  if (folhaAjustes) return;
  const [m, al, mn, cv, loja] = await tentar(() => Promise.all([api('modelos'), api('alarmes'), api('manutencao'), api('conversas/config'), api('loja')])) ?? [];
  if (!m || folhaAjustes) return;
  const tema = localStorage.getItem('tema') || 'escuro';
  const d = folhaAjustes = folha(h`<div class="miolo"><div class="barra"><span></span><h2>Ajustes</h2><button class="link forte" data-fechar>OK</button></div>
    <div class="conteudo">
      <p class="rotulo">WhatsApp</p><div data-bloco-wa>${blocoWa()}</div>
      <p class="rotulo">Alarmes</p><div data-bloco-alarme>${blocoAlarme(al)}</div>
      <p class="rotulo">Conversas com clientes</p>
      <div class="grupo"><div class="item">Avisar quando o cliente responder${simNao('avisar', cv.avisar)}</div>
        <div class="item">Abrir sempre em janela separada${simNao('soltar', sempreSolta.valor)}</div>
      </div>
      <p class="rotulo">Cópia de segurança</p><div data-bloco-copia></div>
      <p class="rotulo">Computador</p><div data-bloco-computador>${blocoComputador(mn)}</div>
      <p class="rotulo">Aparência</p>
      <div class="segmentos" data-temas>${[['escuro', 'Escuro'], ['claro', 'Claro'], ['auto', 'Igual ao Windows']].map(([k, n]) => h`<button data-tema-op="${k}" aria-pressed="${k === tema}">${n}</button>`)}</div>
      <form data-modelos>
        <p class="rotulo">Entrada do aparelho</p>
        <div class="grupo"><textarea class="texto" name="entrada" maxlength="1000" rows="7">${m.atual.entrada}</textarea></div>
        <p class="rotulo">Frases prontas da conversa, uma por linha</p>
        <div class="grupo"><textarea class="texto" name="rapidas" maxlength="3600" rows="5">${cv.rapidas.join('\n')}</textarea></div>
        <p class="rotulo">Aviso de pronto, com nome salvo</p>
        <div class="grupo"><textarea class="texto" name="prontoComNome" maxlength="1000">${m.atual.prontoComNome}</textarea></div>
        <p class="rotulo">Aviso de pronto, sem nome salvo</p>
        <div class="grupo"><textarea class="texto" name="prontoSemNome" maxlength="1000">${m.atual.prontoSemNome}</textarea></div>
        <p class="rotulo">Nova previsão do conserto</p>
        <div class="grupo"><textarea class="texto" name="previsao" maxlength="1000">${m.atual.previsao}</textarea></div>
        <p class="rotulo">Lembrete de agendamento</p>
        <div class="grupo"><textarea class="texto" name="lembrete" maxlength="1000">${m.atual.lembrete}</textarea></div>
        <p class="nota nota-apos">{nome}, {aparelho} e {prazo} são preenchidos sozinhos. Na entrada, {aparelhos} vira a lista com a previsão de cada um.</p>
        <div class="pes"><button class="botao">Salvar mensagens</button><button type="button" class="botao" data-padrao>Usar as originais</button></div>
      </form>
      <form data-loja>
        <p class="rotulo">Papel impresso: dados da loja</p>
        <div class="grupo"><textarea class="texto" name="dados" maxlength="500" rows="4" placeholder="Endereço, CNPJ e telefone">${loja.dados}</textarea></div>
        <p class="rotulo">Papel impresso: garantia</p>
        <div class="grupo"><textarea class="texto" name="garantia" maxlength="1500" rows="4" placeholder="Ex.: Garantia de 90 dias sobre o serviço">${loja.garantia}</textarea></div>
        <div class="pes"><button class="botao">Salvar dados do papel</button></div>
      </form>
      <p class="rotulo">Atalhos do teclado</p>
      <div class="grupo">${[['F2', 'Novo ticket'], ['F3', 'Buscar ticket'], ['F4', 'Agendar'], ['F6', 'Vender'], ['F9', 'Finalizar a venda'], ['Ctrl + Enter', 'Salvar o que está aberto']].map(([k, n]) => h`<div class="item">${n}<span class="valor">${k}</span></div>`)}</div>
      <p class="rotulo">Segurança</p>
      <div class="grupo"><div class="item"><button class="link" data-trocar>Trocar código</button></div><div class="item"><button class="link" data-bloquear>Bloquear agora</button></div></div>
    </div></div>`);
  $('[data-temas]', d).style.marginBottom = '24px';
  for (const f of ['modelos', 'loja']) $(`[data-${f}] .pes`, d).style.marginBottom = '24px';
  $('[data-loja]', d).onsubmit = e => { e.preventDefault(); tentar(async () => { await api('loja', Object.fromEntries(new FormData(e.target)), 'PUT'); avisar('Dados do papel salvos'); }); };
  d.addEventListener('close', () => { folhaAjustes = null; });
  ligarAlarmes(d, al);
  mostrarCopia();
  d.addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if ('conectar' in t.dataset) { t.disabled = true; tentar(() => api('wa/conectar', {})); }
    if ('desconectar' in t.dataset && await perguntar({ titulo: 'Desconectar o WhatsApp?', texto: 'Para enviar mensagens de novo, será preciso ler o QR Code.', sim: 'Desconectar', perigo: true })) tentar(() => api('wa/desconectar', {}));
    if (t.dataset.temaOp) {
      localStorage.setItem('tema', t.dataset.temaOp);
      aplicarTema();
      $$('[data-tema-op]', d).forEach(b => b.setAttribute('aria-pressed', b === t));
    }
    if ('padrao' in t.dataset) for (const k in m.padrao) $('[data-modelos]', d)[k].value = m.padrao[k];
    if (t.closest('[data-al=inicio]')) tentar(async () => { await api('manutencao/inicio', { ligado: t.dataset.v === '1' }, 'PUT'); await mostrarComputador(); });
    const emJanela = t.closest('[data-al=soltar]');
    if (emJanela) { sempreSolta.valor = t.dataset.v === '1'; $$('button', emJanela).forEach(b => b.setAttribute('aria-pressed', b === t)); }
    const conversa = t.closest('[data-al=avisar]');
    if (conversa) tentar(async () => { await api('conversas/config', { [conversa.dataset.al]: t.dataset.v === '1' }, 'PUT'); $$('button', conversa).forEach(b => b.setAttribute('aria-pressed', b === t)); });
    if ('verificar' in t.dataset) { t.disabled = true; tentar(async () => { await api('manutencao/verificar', {}); await mostrarComputador(); }); }
    if ('encerrar' in t.dataset) encerrar();
    if ('trocar' in t.dataset) trocarCodigo();
    if ('bloquear' in t.dataset) { await tentar(() => api('sair', {})); mostrarTrava('entrar'); dizer('bloqueou'); }
  });
  $('[data-modelos]', d).onsubmit = e => {
    e.preventDefault();
    tentar(async () => { const { rapidas, ...textos } = Object.fromEntries(new FormData(e.target)); await api('modelos', textos, 'PUT'); await api('conversas/config', { rapidas }, 'PUT'); avisar('Mensagens salvas'); });
  };
}

async function mostrarCopia() {
  const c = await api('copia'), el = folhaAjustes && $('[data-bloco-copia]', folhaAjustes);
  if (!el) return;
  const ultima = c.em ? `Última cópia: ${quando(c.em)}.` : 'Ainda sem cópia.';
  pintar(el, h`<div class="grupo"><div class="item"><span class="meio quebra"><b>${c.ligada ? 'Cópia no pendrive ligada' : 'Copiar tudo para um pendrive'}</b>
      <small class="${c.erro && 'atrasado'}">${!c.ligada ? 'Se este computador quebrar, a loja não perde nada. Uma vez por dia, sozinho.' : c.andando ? 'Copiando agora.' : `${c.erro} ${ultima} ${c.presente ? '' : 'Conecte o pendrive para atualizar.'}`}</small></span>
      <button type="button" class="link" data-copia="${c.ligada ? 'agora' : 'escolher'}" ${c.andando && 'disabled'}>${c.ligada ? 'Copiar agora' : 'Escolher'}</button></div>
    ${c.ligada && h`<div class="item"><button type="button" class="link" data-copia="escolher">Trocar pendrive</button><button type="button" class="link perigo direita" data-copia="desligar">Parar de copiar</button></div>`}</div>`);
  $$('[data-copia]', el).forEach(b => { b.onclick = () => tentar(async () => {
    const que = b.dataset.copia;
    if (que === 'escolher') return escolherPendrive();
    if (que === 'desligar') { if (!await perguntar({ titulo: 'Parar de copiar?', texto: 'O que já está no pendrive continua lá.', sim: 'Parar', perigo: true })) return; await api('copia', {}, 'DELETE'); return mostrarCopia(); }
    b.disabled = true;
    try { await api('copia/agora', {}); avisar('Cópia feita'); } finally { await mostrarCopia(); }
  }); });
}
async function escolherPendrive() {
  const l = await api('copia/discos'), d = folha(h`<div class="barra"><button type="button" class="link" data-fechar>Cancelar</button><h2>Escolha o pendrive</h2><button type="button" class="link" data-de-novo>Procurar</button></div>
    <div class="conteudo">${l.length ? h`<div class="grupo">${l.map(x => h`<button type="button" class="item" data-disco="${x.disco}">Disco ${x.disco.replace('\\', '')}<span class="valor">${x.livre != null && `${(x.livre / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} GB livres`}</span>${icone('seta', 'p seta')}</button>`)}</div>`
      : h`<div class="vazio curto"><h2>Nenhum pendrive conectado</h2><p>Conecte um e clique em Procurar.</p></div>`}
      <p class="nota">Vão os dados e as fotos dos clientes: guarde o pendrive em lugar seguro.</p></div>`, 'folha baixa');
  $('[data-de-novo]', d).onclick = () => { d.close(); tentar(escolherPendrive); };
  $$('[data-disco]', d).forEach(b => { b.onclick = () => tentar(async () => { $$('button', d).forEach(x => { x.disabled = true; }); avisar('Copiando. Não tire o pendrive'); try { await api('copia', { disco: b.dataset.disco }); avisar('Cópia feita. Agora ela é automática'); } finally { d.close(); await mostrarCopia(); } }); });
}

const mostrarComputador = async () => { const m = await api('manutencao'); pintar(folhaAjustes && $('[data-bloco-computador]', folhaAjustes), blocoComputador(m)); };

function trocarCodigo() {
  const campo = (n, r) => h`<label class="item">${r}<input type="password" name="${n}" inputmode="numeric" maxlength="6" placeholder="6 números" autocomplete="off"></label>`;
  const d = folha(h`<form novalidate><div class="barra"><button type="button" class="link" data-fechar>Cancelar</button><h2>Trocar código</h2><button class="link forte">Salvar</button></div>
    <div class="conteudo"><p class="erro" role="alert"></p><div class="grupo">${campo('atual', 'Código atual')}${campo('novo', 'Código novo')}${campo('repete', 'Repita o novo')}</div></div></form>`, 'folha baixa');
  $('form', d).onsubmit = async e => {
    e.preventDefault();
    const c = Object.fromEntries(new FormData(e.target));
    try {
      if (c.novo !== c.repete) throw new Error('Os códigos novos não são iguais');
      await api('pin', c);
      d.close();
      avisar('Código trocado');
    } catch (erro) { $('.erro', d).textContent = erro.message; }
  };
}

/* ---------- Atualizações ao vivo ---------- */
const fonte = new EventSource('/api/eventos');
const religando = $('#religando');
let caiu = 0;
fonte.onerror = () => { caiu ||= setTimeout(() => { religando.hidden = false; }, 1500); };
fonte.onopen = () => {
  if (!caiu) return;
  clearTimeout(caiu); caiu = 0; religando.hidden = true;
  // Voltou depois de uma queda: a sessão é outra, então pede o código. O que estava aberto fica no rascunho.
  tentar(async () => { const s = await api('sessao'); if (!s.logado && !$('#app').hidden) mostrarTrava('entrar'); });
};
fonte.onmessage = ({ data }) => {
  if (data === 'encerrado') { fonte.close(); close(); religando.textContent = 'Programa encerrado com tudo salvo. Pode fechar esta janela.'; religando.hidden = false; return; }
  if ($('#app').hidden) return;
  tentar(async () => {
    if (data === 'wa') {
      wa = await api('wa');
      if (folhaAjustes) pintar($('[data-bloco-wa]', folhaAjustes), blocoWa());
      pintar($('[data-linha-wa]'), linhaWa());
      pintar($('[data-wa]'), avisoWa(wa));
    }
    if (data === 'estoque') await recarregarEstoque();
    if (data === 'vendas') { await recarregarVendas(); await recarregarClientes(); }
    if (data === 'clientes') await recarregarClientes();
    if (data === 'faturamento') await recarregarFaturamento();
    if (data === 'alarme' && !solta) await conferirAlarme();
    if (data === 'manutencao' && folhaAjustes) { await mostrarComputador(); await mostrarCopia(); }
    if (data === 'conversas') { await conferirRecados(); await recarregarConversas(); await recarregarTickets(); }
    if (data === 'envios') { await recarregarConversas(); await historico(); await recarregarTickets(); await recarregarAgenda(); }
  });
};

const s = await tentar(() => api('sessao'));
if (s) s.logado ? await entrar() : mostrarTrava(s.configurado ? 'entrar' : 'criar');
