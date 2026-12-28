import { $, $$, api, h, icone, paraCampo, pintar, plural, quando, reais } from './util.js';
import { abrirVenda } from './vendas.js';
import { abrirAntigo, abrirTicket, filtrarPor } from './tickets.js';

const TIPOS = { dia: 'Dia', semana: 'Semana', mes: 'Mês', ano: 'Ano', periodo: 'Período' };
const ORDENS = { recentes: 'Mais recentes', maior: 'Maior valor', grupos: 'Somado' };
const SOMADO = { hora: 'Por hora', dia: 'Por dia', mes: 'Por mês' };
const ANTES = { dia: 'ontem', semana: 'na semana anterior', mes: 'no mês anterior', ano: 'no ano anterior' };
const guardar = (k, v) => localStorage.setItem('faturamento-' + k, v), lembrar = (k, lista, padrao) => { const v = localStorage.getItem('faturamento-' + k); return v in lista ? v : padrao; };

let raiz = null, tipo = lembrar('tipo', TIPOS, 'mes'), ordem = lembrar('ordem', ORDENS, 'recentes'), ref = Date.now(), seguindo = true, faixa = null, limite = 100, vez = 0, dados = null;

const zero = ms => new Date(ms).setHours(0, 0, 0, 0);
const mais = (ms, dias) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + dias).getTime(); };
const mesDe = (ms, n = 0) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth() + n, 1).getTime(); };
const anoDe = (ms, n = 0) => new Date(new Date(ms).getFullYear() + n, 0, 1).getTime();

/** n = -1 é o período anterior, 1 o seguinte. */
function intervalo(n = 0) {
  if (tipo === 'dia') return [mais(ref, n), mais(ref, n + 1)];
  if (tipo === 'semana') { const p = mais(ref, -new Date(ref).getDay()); return [mais(p, 7 * n), mais(p, 7 * n + 7)]; }
  if (tipo === 'mes') return [mesDe(ref, n), mesDe(ref, n + 1)];
  if (tipo === 'ano') return [anoDe(ref, n), anoDe(ref, n + 1)];
  return faixa;
}
const data = (ms, o) => new Date(ms).toLocaleDateString('pt-BR', o), maiuscula = s => s.charAt(0).toUpperCase() + s.slice(1);
const curta = ms => data(ms, { day: '2-digit', month: '2-digit', year: 'numeric' });
function titulo([de, ate]) {
  if (tipo === 'dia') return de === zero(Date.now()) ? 'Hoje' : de === mais(Date.now(), -1) ? 'Ontem' : maiuscula(data(de, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
  if (tipo === 'mes') return maiuscula(data(de, { month: 'long', year: 'numeric' }));
  if (tipo === 'ano') return data(de, { year: 'numeric' });
  return `${curta(de)} a ${curta(mais(ate, -1))}`;
}
const nomeGrupo = (g, por) => por === 'hora' ? `${new Date(g).getHours()}h às ${new Date(g).getHours() + 1}h` : por === 'dia' ? maiuscula(data(g, { weekday: 'long', day: '2-digit', month: '2-digit' })) : maiuscula(data(g, { month: 'long', year: 'numeric' }));
const eixo = (g, por) => por === 'hora' ? new Date(g).getHours() + 'h' : por === 'mes' ? data(g, { month: 'short' }).replace('.', '') : tipo === 'semana' ? data(g, { weekday: 'short' }).replace('.', '') : tipo === 'mes' ? String(new Date(g).getDate()) : data(g, { day: '2-digit', month: '2-digit' });

export async function telaFaturamento(el) {
  raiz = el;
  if (seguindo) ref = Date.now();
  faixa ??= [mais(Date.now(), -29), mais(Date.now(), 1)];
  pintar(el, h`<div class="pagina faturamento"><div class="topo"><h1>Faturamento</h1><div class="segmentos" data-tipos>${Object.entries(TIPOS).map(([k, n]) => h`<button data-tipo="${k}" aria-pressed="${k === tipo}">${n}</button>`)}</div></div>
    <div class="passo" data-passo></div><div class="rola" data-corpo></div></div>`);
  $('[data-tipos]', el).onclick = e => { const b = e.target.closest('[data-tipo]'); if (b) mudar(b.dataset.tipo, Date.now()); };
  cabeca();
  await buscar();
}

function mudar(novo, quandoRef) {
  tipo = novo; ref = quandoRef; limite = 100;
  if (tipo !== 'periodo') guardar('tipo', tipo);
  $$('[data-tipo]', raiz).forEach(b => b.setAttribute('aria-pressed', b.dataset.tipo === tipo));
  cabeca();
  buscar();
}

function cabeca() {
  const el = $('[data-passo]', raiz), agora = Date.now();
  if (tipo === 'periodo') {
    const dia = ms => paraCampo(ms).slice(0, 10);
    pintar(el, h`<label>De <input type="date" name="de" value="${dia(faixa[0])}"></label><label>até <input type="date" name="ate" value="${dia(mais(faixa[1], -1))}"></label>
      <div class="fichas">${[7, 30, 90, 365].map(n => h`<button data-ultimos="${n}">${n === 365 ? '1 ano' : n + ' dias'}</button>`)}</div><span class="erro" role="alert"></span>`);
    const [de, ate] = $$('input', el);
    de.onchange = ate.onchange = () => {
      if (!de.value || !ate.value) return;
      const a = new Date(de.value + 'T00:00').getTime(), b = mais(new Date(ate.value + 'T00:00').getTime(), 1), erro = $('.erro', el);
      // Enquanto o ano está sendo digitado, a data ainda não faz sentido.
      if (a < new Date(2000, 0, 1)) return;
      erro.textContent = b <= a ? 'O fim precisa ser depois do começo' : '';
      if (b > a) { faixa = [a, b]; limite = 100; buscar(); }
    };
    $('.fichas', el).onclick = e => { const n = Number(e.target.closest('button')?.dataset.ultimos); if (n) { faixa = [mais(Date.now(), 1 - n), mais(Date.now(), 1)]; limite = 100; cabeca(); buscar(); } };
    return;
  }
  const i = intervalo();
  seguindo = agora >= i[0] && agora < i[1];
  pintar(el, h`<button class="redondo voltar" data-ir="-1" aria-label="Anterior">${icone('seta')}</button><h2>${titulo(i)}</h2><button class="redondo" data-ir="1" aria-label="Próximo" ${i[1] > agora && 'disabled'}>${icone('seta')}</button>
    ${!seguindo && h`<button class="link" data-hoje>Voltar para hoje</button>`}`);
  $$('[data-ir]', el).forEach(b => { b.onclick = () => mudar(tipo, intervalo(Number(b.dataset.ir))[0]); });
  const hoje = $('[data-hoje]', el);
  if (hoje) hoje.onclick = () => mudar(tipo, Date.now());
}

async function buscar() {
  const minha = ++vez, [de, ate] = intervalo(), anterior = tipo === 'periodo' ? de - (ate - de) : intervalo(-1)[0];
  const r = await api(`faturamento?de=${de}&ate=${ate}&anterior=${anterior}&ordem=${ordem}&limite=${limite}`);
  if (minha === vez) { dados = r; mostrar(); }
}
/** Entrou ou saiu um valor: atualiza a tela aberta sem mudar o lugar. */
export async function recarregarFaturamento() { if (raiz?.isConnected) await buscar(); }

function comparar(r) {
  const a = r.anterior?.total, ate = r.anterior?.parcial && tipo !== 'periodo' ? ' até este ponto' : '', antes = ANTES[tipo] ?? 'no período anterior';
  const nome = tipo === 'dia' && !seguindo ? 'no dia anterior' : antes;
  if (!a) return `Nada ${nome}${ate}`;
  const p = Math.round((r.total - a) / a * 100);
  return h`${p ? `${Math.abs(p)}% a ${p > 0 ? 'mais' : 'menos'} que` : 'Igual a'} ${nome}${ate} (${reais(a)})`;
}

function mostrar() {
  const el = $('[data-corpo]', raiz), r = dados, alto = el.scrollTop;
  pintar(el, h`<div class="cartoes">
      <div class="cartao principal"><span>Entrou</span><b>${reais(r.total)}</b><small>${comparar(r)}</small></div>
      <div class="cartao"><span>Vendas e consertos</span><b>${r.n}</b><small>${r.n ? `Média de ${reais(r.total / r.n)} cada` : 'Nenhum neste período'}</small></div>
      <div class="cartao"><span>Falta receber</span><b>${reais(r.prontos.total + r.abertos.total)}</b><small>${reais(r.prontos.total)} já pronto</small></div>
    </div>
    ${r.semValor > 0 && h`<div class="grupo"><button class="item" data-sem-valor><span class="meio quebra"><b>${plural(r.semValor, 'aparelho entregue sem valor', 'aparelhos entregues sem valor')}</b><small>Informe quanto entrou para a conta ficar certa</small></span>${icone('seta', 'p seta')}</button></div>`}
    <div class="grupo grafico" data-grafico></div>
    ${r.formas.length > 0 && h`<div class="grupo formas-pagas">${r.formas.map(f => h`<div><span>${f.forma}</span><b>${reais(f.total)}</b></div>`)}</div>`}
    <div class="topo-lista"><h2>${ordem === 'grupos' ? SOMADO[r.por] : 'Entradas'}</h2><div class="segmentos curto">${Object.entries(ORDENS).map(([k, n]) => h`<button data-ordem="${k}" aria-pressed="${k === ordem}">${k === 'grupos' ? SOMADO[r.por] : n}</button>`)}</div></div>
    ${ordem === 'grupos' ? somado(r) : entradas(r)}`);
  grafico($('[data-grafico]', el), r);
  el.scrollTop = alto;
  el.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.ticket) abrirTicket(Number(b.dataset.ticket));
    if (b.dataset.venda) (b.dataset.os ? abrirAntigo : abrirVenda)(Number(b.dataset.venda));
    if (b.dataset.grupo && r.por !== 'hora') mudar(r.por === 'mes' ? 'mes' : 'dia', Number(b.dataset.grupo));
    if (b.dataset.ordem) { ordem = b.dataset.ordem; guardar('ordem', ordem); buscar(); }
    if ('mais' in b.dataset) { limite += 300; buscar(); }
    if ('semValor' in b.dataset) { filtrarPor('sem-valor'); dispatchEvent(new CustomEvent('ir', { detail: 'tickets' })); }
  };
}

const entradas = r => r.entradas.length ? h`<div class="grupo">${r.entradas.map(e => h`<button class="item" ${e.venda ? h`data-venda="${e.id}" data-os="${e.os}"` : h`data-ticket="${e.id}"`}><span class="meio"><b>${e.modelo || e.item || 'Venda'}</b><small>${e.nome && e.nome + ' · '}${quando(e.pago_em)}</small></span>
    <b class="dinheiro">${reais(e.valor)}</b></button>`)}</div>${r.mais && h`<button class="botao largo" data-mais>Mostrar mais</button>`}`
  : h`<p class="nota">Vendas e tickets pagos aparecem aqui.</p>`;

function somado(r) {
  const com = r.grupos.filter(g => g.n).reverse();
  return com.length ? h`<div class="grupo">${com.map(g => h`<button class="item" data-grupo="${g.inicio}" ${r.por === 'hora' && 'disabled'}><span class="meio"><b>${nomeGrupo(g.inicio, r.por)}</b><small>${plural(g.n, 'entrada', 'entradas')}</small></span><b class="dinheiro">${reais(g.total)}</b></button>`)}</div>`
    : h`<p class="nota">Nada entrou neste período.</p>`;
}

/** Topo redondo logo acima da maior barra: 1, 2, 2,5 ou 5 vezes uma potência de dez. */
function teto(v) {
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map(n => n * p).find(n => n >= v);
}
const semCentavos = c => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: c % 100 ? 2 : 0 });

function grafico(el, r) {
  const maior = Math.max(...r.grupos.map(g => g.total));
  if (!maior) { el.hidden = true; return; }
  const topo = teto(maior), n = r.grupos.length, salto = n <= 12 ? 1 : Math.ceil(n / 12), agora = Date.now();
  pintar(el, h`<div class="linhas" aria-hidden="true">${[topo, topo / 2, 0].map(v => h`<span>${semCentavos(v)}</span>`)}</div>
    <div class="barras">${r.grupos.map((g, i) => h`<button type="button" class="coluna-barra" data-grupo="${g.inicio}" data-i="${i}" aria-label="${nomeGrupo(g.inicio, r.por)}: ${reais(g.total)}"><i></i><span>${i % salto === 0 && eixo(g.inicio, r.por)}</span></button>`)}</div>
    <div class="dica" hidden></div>`);
  const dica = $('.dica', el);
  $$('.coluna-barra', el).forEach((b, i) => {
    const g = r.grupos[i];
    $('i', b).style.height = g.total / topo * 100 + '%';
    b.classList.toggle('atual', agora >= g.inicio && (i === n - 1 ? seguindo : agora < r.grupos[i + 1].inicio));
    b.classList.toggle('parada', r.por === 'hora');
  });
  const ver = e => {
    const b = e.target.closest('.coluna-barra');
    if (!b) return;
    const g = r.grupos[b.dataset.i], a = el.getBoundingClientRect(), c = b.getBoundingClientRect();
    pintar(dica, h`<b>${reais(g.total)}</b><span>${nomeGrupo(g.inicio, r.por)}</span>${g.n > 0 && h`<span>${plural(g.n, 'entrada', 'entradas')}</span>`}`);
    dica.hidden = false;
    dica.style.left = Math.min(a.width - dica.offsetWidth - 8, Math.max(8, c.left - a.left + c.width / 2 - dica.offsetWidth / 2)) + 'px';
  };
  const barras = $('.barras', el);
  barras.addEventListener('pointerover', ver);
  barras.addEventListener('focusin', ver);
  for (const x of ['pointerleave', 'focusout']) barras.addEventListener(x, () => { dica.hidden = true; });
}
