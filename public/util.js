class Html { constructor(t) { this.t = t; } toString() { return this.t; } }
const escapar = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const valor = v => v == null || v === false ? '' : v instanceof Html ? v.t : Array.isArray(v) ? v.map(valor).join('') : escapar(v);

/** Modelo de HTML que escapa tudo que não veio de outro h``. */
export const h = (partes, ...vs) => new Html(partes.reduce((s, p, i) => s + valor(vs[i - 1]) + p));
export const $ = (s, em = document) => em.querySelector(s);
export const $$ = (s, em = document) => [...em.querySelectorAll(s)];
export const pintar = (el, html) => { if (el) el.innerHTML = valor(html); };
export const icone = (nome, classe = '') => h`<svg class="i ${classe}" aria-hidden="true"><use href="#i-${nome}"/></svg>`;

export async function api(caminho, corpo, metodo) {
  let r;
  // O guardião religa o programa em segundos: leitura espera por ele; gravação avisa, para nunca salvar duas vezes.
  for (let i = 0; !r; i++) try {
    r = await fetch('/api/' + caminho, corpo === undefined && !metodo ? {} : {
      method: metodo ?? 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo ?? {}),
    });
  } catch {
    if (corpo !== undefined || metodo || i >= 5) throw new Error('O programa está religando. Tente de novo em alguns segundos.');
    await new Promise(ok => setTimeout(ok, 700));
  }
  const d = await r.json();
  if (r.status === 401 && !['entrar', 'pin'].includes(caminho)) dispatchEvent(new Event('bloquear'));
  if (!r.ok) throw Object.assign(new Error(d.erro), { status: r.status });
  return d;
}

let relogio;
/** acao = { texto, fn } mostra um botão, como Desfazer. */
export function avisar(texto, ruim = false, acao) {
  const f = $('#faixa');
  // Dentro de uma folha aberta, o aviso precisa ficar por cima dela.
  ($$('dialog[open]').at(-1) ?? document.body).append(f);
  pintar(f, h`${texto}${acao && h`<button class="link">${acao.texto}</button>`}`);
  if (acao) $('button', f).onclick = () => { f.classList.remove('visivel'); acao.fn(); };
  f.classList.toggle('ruim', ruim);
  f.offsetWidth;
  f.classList.add('visivel');
  clearTimeout(relogio);
  relogio = setTimeout(() => f.classList.remove('visivel'), acao ? 7000 : ruim ? 5000 : 2800);
}
/** Executa e mostra o erro na faixa. Devolve undefined se falhar. */
export const tentar = async fn => { try { return await fn(); } catch (e) { avisar(e.message, true); } };

export function folha(html, classe = 'folha') {
  const d = document.createElement('dialog');
  d.className = classe;
  pintar(d, html);
  document.body.append(d);
  d.addEventListener('close', () => { dispatchEvent(new Event('camada')); if (d.contains($('#faixa'))) document.body.append($('#faixa')); d.remove(); });
  d.addEventListener('click', e => { if (e.target.closest('[data-fechar]')) d.close(); });
  d.showModal();
  dispatchEvent(new Event('camada'));
  return d;
}

/** true = sim, false = não, null = saiu com Esc sem responder. */
export function perguntar({ titulo, texto, sim, nao = 'Cancelar', perigo, focarSim }) {
  return new Promise(ok => {
    const d = folha(h`<h2>${titulo}</h2><p>${texto}</p><div class="escolhas">
      <button class="botao" data-fechar>${nao}</button>
      <button class="botao ${perigo ? 'perigo' : 'azul'}" data-sim ${focarSim && 'autofocus'}>${sim}</button></div>`, 'alerta');
    let r = null;
    $('[data-fechar]', d).addEventListener('click', () => { r = false; });
    $('[data-sim]', d).onclick = () => { r = true; d.close(); };
    d.addEventListener('close', () => ok(r));
  });
}

export const digitos = v => String(v ?? '').replace(/\D/g, '');
export function fone(v) {
  const d = digitos(v);
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(d);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : '+' + d;
}
export const cpf = v => digitos(v).replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');

/** Formata enquanto digita, sem brigar com quem está corrigindo o meio do número. */
export function mascarar(input, tipo) {
  input.addEventListener('input', () => {
    if (input.selectionStart !== input.value.length || input.value.startsWith('+')) return;
    let d = digitos(input.value);
    if (tipo === 'cpf') {
      d = d.slice(0, 11);
      input.value = d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, '$1-$2');
    } else {
      if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
      d = d.slice(0, 11);
      input.value = d.length < 3 ? d : `(${d.slice(0, 2)}) ` + (d.length < 7 ? d.slice(2) : d.slice(2, -4) + '-' + d.slice(-4));
    }
  });
}

const fHora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }), fCurta = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
export const horaDe = ms => fHora.format(ms);
export function quando(ms) {
  const d = new Date(ms), hora = horaDe(d);
  const dias = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 864e5);
  return dias === 0 ? `hoje, ${hora}` : dias === 1 ? `ontem, ${hora}` : dias === -1 ? `amanhã, ${hora}` : fCurta.format(d) + `, ${hora}`;
}
export const semAcento = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const fReais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const reais = centavos => fReais.format(centavos / 100);
/** Centavos do jeito que aparecem em um campo de dinheiro. */
export const campoReais = centavos => centavos == null ? '' : reais(centavos).replace(/\s/g, ' ');
/** Todo campo com data-reais mostra R$ e os pontos sozinho enquanto se digita: 1250 vira R$ 1.250, e ao sair, R$ 1.250,00. */
export function ligarDinheiro() {
  const montar = (t, antes) => {
    const [int, ...dec] = t.replace(/[^\d,]/g, '').split(','), n = int.replace(/^0+(?=\d)/, '').slice(0, 7);
    return n || dec.length ? antes + (n || '0').replace(/\B(?=(\d{3})+$)/g, '.') + (dec.length ? ',' + dec.join('').slice(0, 2) : '') : '';
  };
  const antes = c => c.dataset.reais === 'sem' ? '' : 'R$ ';
  addEventListener('input', e => {
    const c = e.target;
    if (!c.matches?.('[data-reais]')) return;
    let v = c.value, resto = v.slice(c.selectionStart).replace(/[^\d,]/g, '').length;
    // O ponto do teclado numérico vale como vírgula; colado de fora, "80.50" também.
    if (!v.includes(',') && (e.data === '.' || e.inputType === 'insertFromPaste')) v = v.replace(/\.(\d{0,2})$/, ',$1');
    v = c.value = montar(v, antes(c));
    let i = v.length;
    while (resto > 0 && i > 0) if (/[\d,]/.test(v[--i])) resto--;
    if (document.activeElement === c) c.setSelectionRange(i, i);
  }, true);
  addEventListener('focusout', e => {
    const c = e.target;
    if (!c.matches?.('[data-reais]') || !/\d/.test(c.value)) return;
    const [int, dec = ''] = c.value.split(',');
    c.value = int + ',' + dec.padEnd(2, '0');
  }, true);
}
/** Data no formato dos campos de dia e hora: 2026-12-28T14:00 */
export function paraCampo(ms) {
  if (!ms) return '';
  const d = new Date(ms), z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}

/**
 * Sugestões enquanto se digita, nunca obrigatórias: Enter sem escolher mantém o que foi escrito.
 * buscar(texto) devolve [{ titulo, detalhe, ... }]; escolher(item) preenche.
 */
export function sugerir(input, buscar, escolher, minimo = 2) {
  let lista = [], i = -1, vez = 0, espera;
  const caixa = document.createElement('div'), linha = input.closest('.item, .busca');
  caixa.className = 'sugestoes';
  caixa.hidden = true;
  (input.closest('dialog') ?? input.closest('.pagina')).append(caixa);
  const fechar = () => { clearTimeout(espera); caixa.hidden = true; vez++; i = -1; };
  const marcar = () => $$('button', caixa).forEach((b, n) => b.setAttribute('aria-current', n === i));
  const usar = n => { const c = lista[n]; fechar(); escolher(c); };
  input.addEventListener('input', () => {
    clearTimeout(espera);
    const minha = ++vez;
    if (input.value.trim().length < minimo) return fechar();
    espera = setTimeout(async () => {
      const r = await buscar(input.value).catch(() => []);
      if (minha !== vez || document.activeElement !== input) return;
      lista = r; i = -1;
      caixa.hidden = !r.length;
      if (!r.length) return;
      pintar(caixa, r.map((c, n) => h`<button type="button" tabindex="-1" data-n="${n}"><b>${c.titulo}</b><small>${c.detalhe}</small></button>`));
      const p = linha.getBoundingClientRect(), cabe = p.bottom + caixa.offsetHeight < innerHeight - 8;
      Object.assign(caixa.style, { left: p.left + 'px', width: p.width + 'px', top: (cabe ? p.bottom : p.top - caixa.offsetHeight) + 'px' });
    }, 90);
  });
  input.addEventListener('keydown', e => {
    if (caixa.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); i = i < 0 && e.key === 'ArrowUp' ? lista.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + lista.length) % lista.length; marcar(); }
    else if (e.key === 'Enter' && !e.ctrlKey && i >= 0) { e.preventDefault(); usar(i); }
    else if (e.key === 'Enter') fechar();
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(); }
  });
  input.addEventListener('blur', fechar);
  input.closest('.conteudo')?.addEventListener('scroll', fechar, { passive: true });
  caixa.addEventListener('pointerdown', e => { e.preventDefault(); const b = e.target.closest('button'); if (b) usar(Number(b.dataset.n)); });
}
const pedir = (caminho, q) => api(caminho + encodeURIComponent(q));
/** Clientes que já passaram pela loja, por nome, telefone ou CPF. */
export const sugerirCliente = (input, escolher) => sugerir(input, async q => (await pedir('sugestoes?q=', q)).map(c => ({ ...c, titulo: c.nome, detalhe: fone(c.telefone) })), escolher, input.name === 'nome' ? 2 : 4);
/** tipo: modelo ou servico. */
export const sugerirTexto = (input, tipo, depois = () => {}) => sugerir(input, async q => (await pedir(`completar?tipo=${tipo}&q=`, q)).map(c => ({ titulo: c.texto })), c => { input.value = c.titulo; depois(); });

export const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
