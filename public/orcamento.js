import { $, $$, api, campoReais, h, icone, pintar, reais, sugerir } from './util.js';

const ATALHOS = { pct: [5, 10, 15, 20], fixo: [50, 100, 150, 200] };
const pct = v => Number(String(v ?? '').replace(/[%\s]/g, '').replace(',', '.')) || 0;
const emCentavos = v => typeof v === 'number' ? v : Math.round((Number(String(v ?? '').replace(/[R$\s.]/g, '').replace(',', '.')) || 0) * 100);
/** Peças mais a mão de obra, que é uma porcentagem delas ou um valor fixo. */
export const contaDe = (pecas, { acrescimo, mao_obra } = {}) => Math.round(pecas.reduce((s, p) => s + p.preco * p.qtd, 0) * (1 + pct(acrescimo) / 100)) + emCentavos(mao_obra);
export const comMaoDeObra = ({ acrescimo, mao_obra }) => mao_obra ? `mão de obra de ${reais(emCentavos(mao_obra))}` : acrescimo ? `${String(pct(acrescimo)).replace('.', ',')}%` : '';
export const quantas = n => n > 0 ? 'tem ' + n : 'zerado';

/**
 * Peças do estoque e valor de um aparelho. O valor acompanha as peças e a mão de obra até alguém escrever outro;
 * daí vale o escrito, com um atalho para voltar à conta.
 */
export function campoOrcamento(el, { v, foco, modelo, problemas, aoMudar }) {
  // tem: quanto há contando as que este ticket já pegou.
  let pecas = (v.pecas ?? []).map(p => ({ ...p, tem: p.tem ?? p.estoque + p.qtd })), grupos = [], abertos = new Set(), vez = 0, espera, ultimo = '';
  const valor = v.valor == null ? '' : typeof v.valor === 'string' ? v.valor : campoReais(v.valor);
  let manual = v.valorManual ?? (v.valor != null && v.valor !== contaDe(pecas, v));
  // Sem nada escolhido, começa do jeito que o técnico usou da última vez.
  let modo = v.mao_obra ? 'fixo' : v.acrescimo ? 'pct' : localStorage.getItem('mao-de-obra') === 'fixo' ? 'fixo' : 'pct';
  const mao = typeof v.mao_obra === 'number' ? campoReais(v.mao_obra) : v.mao_obra ?? '';
  pintar(el, h`<p class="rotulo">Peças do estoque</p><div data-escolhidas></div><div data-sugeridas></div>
    <label class="busca">${icone('busca', 'p')}<input data-procurar placeholder="Procurar outra peça" autocomplete="off" aria-label="Procurar peça no estoque"></label>
    <div data-acrescimo><div class="rotulo com-acao">Mão de obra<div class="segmentos curto" data-modos><button type="button" data-modo="pct">Porcentagem</button><button type="button" data-modo="fixo">Valor fixo</button></div></div>
      <div class="fichas" data-de="pct">${ATALHOS.pct.map(n => h`<button type="button" data-pct="${n}">${n}%</button>`)}
      <label class="pct"><input name="acrescimo" value="${String(v.acrescimo ?? '').replace('.', ',')}" placeholder="Outra" inputmode="decimal" autocomplete="off" maxlength="7" aria-label="Outra porcentagem">%</label></div>
      <div class="fichas" data-de="fixo">${ATALHOS.fixo.map(n => h`<button type="button" data-fixo="${n}">R$ ${n}</button>`)}
        <label class="pct dinheiro-fixo"><input name="mao_obra" data-reais value="${mao}" placeholder="Outro valor" inputmode="decimal" autocomplete="off" maxlength="18" aria-label="Outro valor de mão de obra"></label></div></div>
    <p class="rotulo">Valor</p><div class="grupo"><label class="item">Valor do serviço<input name="valor" data-reais value="${valor}" placeholder="R$ (opcional)" inputmode="decimal" autocomplete="off" maxlength="18" ${foco && 'autofocus'}></label></div>
    <p class="nota nota-apos" data-conta aria-live="polite"></p>`);
  const campo = $('[name=valor]', el), porcento = $('[name=acrescimo]', el), fixo = $('[name=mao_obra]', el);
  // Só vale o modo escolhido; o outro fica guardado na tela caso mude de ideia.
  const obra = () => modo === 'pct' ? { acrescimo: porcento.value, mao_obra: '' } : { acrescimo: '', mao_obra: fixo.value };

  const linha = p => h`<button type="button" class="item" data-por="${p.id}"><span class="meio"><b>${p.nome}</b><small class="${p.preco < 100 && 'atrasado'}">${quantas(p.estoque)}${p.preco < 100 && ', confira o preço no Estoque'}</small></span><span class="valor">${reais(p.preco)}</span></button>`;
  function sugeridas() {
    const livre = p => !pecas.some(x => x.id === p.id);
    pintar($('[data-sugeridas]', el), grupos.map(g => {
      const servem = g.servem.filter(livre), outras = g.outras.filter(livre), aberto = abertos.has(g.grupo);
      if (!servem.length && !outras.length && g.servem.length + g.outras.length) return '';
      return h`<div class="grupo opcoes"><p class="titulo-opcoes">${g.servem.length ? `${g.grupo} para ${modelo()}` : modelo() ? `${g.grupo}: ${g.outras.length ? 'nenhum nome com ' + modelo() : 'nada no estoque'}` : `${g.grupo}: escreva o modelo para ver as que servem`}</p>
        ${servem.map(linha)}${outras.length > 0 && h`<button type="button" class="item" data-todas="${g.grupo}" aria-expanded="${aberto}"><span class="link">${aberto ? 'Esconder' : 'Ver'} ${g.servem.length ? 'as outras' : 'todas'} (${outras.length})</span></button>`}
        ${aberto && h`<div class="opcoes-todas">${outras.map(linha)}</div>`}</div>`;
    }));
  }
  function escolhidas() {
    pintar($('[data-escolhidas]', el), pecas.length > 0 && h`<div class="grupo">${pecas.map(p => h`<div class="item" data-peca="${p.id}"><span class="meio"><b>${p.nome}</b><small class="${p.qtd > p.tem && 'atrasado'}">${reais(p.preco)}, ${p.qtd > p.tem ? p.tem > 0 ? `só tem ${p.tem}` : 'zerado no estoque' : 'tem ' + p.tem}</small></span>
      <span class="contador"><button type="button" class="redondo" data-qtd="-1" aria-label="${p.qtd > 1 ? 'Menos uma' : 'Tirar'}">${icone(p.qtd > 1 ? 'menos' : 'x', 'p')}</button><b>${p.qtd}</b><button type="button" class="redondo" data-qtd="1" aria-label="Mais uma">${icone('mais', 'p')}</button></span></div>`)}</div>`);
  }
  function somar() {
    const conta = contaDe(pecas, obra()), base = contaDe(pecas), diferenca = conta - base;
    $$('[data-modo]', el).forEach(b => b.setAttribute('aria-pressed', b.dataset.modo === modo));
    $$('[data-de]', el).forEach(x => { x.hidden = x.dataset.de !== modo; });
    $$('[data-fixo]', el).forEach(b => b.setAttribute('aria-pressed', b.dataset.fixo * 100 === emCentavos(fixo.value)));
    $('[data-acrescimo]', el).hidden = !pecas.length;
    $$('[data-pct]', el).forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.pct) === pct(porcento.value)));
    if (!manual) campo.value = pecas.length ? campoReais(conta) : '';
    pintar($('[data-conta]', el), pecas.length > 0 && h`Peças ${reais(base)}${diferenca > 0 && ` + ${modo === 'pct' ? `${comMaoDeObra(obra())} (${reais(diferenca)})` : `mão de obra ${reais(diferenca)}`} = ${reais(conta)}`}${manual && h`. <button type="button" class="link" data-usar-conta>Usar ${reais(conta)}</button>`}`);
  }
  const mudou = () => { escolhidas(); sugeridas(); somar(); aoMudar(); };
  function por(p) {
    const ja = pecas.find(x => x.id === p.id);
    if (ja) ja.qtd++; else pecas.push({ id: p.id, nome: p.nome, preco: p.preco, tem: p.estoque, qtd: 1 });
    mudou();
  }
  /** Mudou o modelo ou um problema: busca de novo as peças que servem. */
  function atualizar() {
    const q = new URLSearchParams([['modelo', modelo()], ...problemas().map(p => ['problema', p])]).toString();
    if (q === ultimo) return;
    ultimo = q;
    clearTimeout(espera);
    espera = setTimeout(async () => {
      const minha = ++vez, r = problemas().length ? await api('estoque/pecas?' + q).catch(() => []) : [];
      if (minha === vez) { grupos = r; sugeridas(); }
    }, 180);
  }

  el.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.por) por(grupos.flatMap(g => [...g.servem, ...g.outras]).find(p => p.id === Number(d.por)));
    if (d.todas) { abertos.has(d.todas) ? abertos.delete(d.todas) : abertos.add(d.todas); sugeridas(); }
    if (d.qtd) { const p = pecas.find(x => x.id === Number(b.closest('[data-peca]').dataset.peca)); p.qtd = Math.min(99, p.qtd + Number(d.qtd)); if (p.qtd < 1) pecas = pecas.filter(x => x !== p); mudou(); }
    if (d.pct) { porcento.value = pct(porcento.value) === Number(d.pct) ? '' : d.pct; somar(); aoMudar(); }
    if (d.fixo) { fixo.value = emCentavos(fixo.value) === d.fixo * 100 ? '' : campoReais(d.fixo * 100); somar(); aoMudar(); }
    if (d.modo) { modo = d.modo; localStorage.setItem('mao-de-obra', modo); somar(); aoMudar(); }
    if ('usarConta' in d) { manual = false; somar(); aoMudar(); }
  });
  porcento.addEventListener('input', () => { porcento.value = porcento.value.replace('.', ',').replace(/[^\d,]/g, '').replace(/(,\d{0,2}).*/, '$1'); somar(); });
  fixo.addEventListener('input', somar);
  campo.addEventListener('input', () => { manual = true; somar(); });
  // Apagou o valor escrito: volta a valer a conta.
  campo.addEventListener('change', () => { if (!campo.value.trim() && pecas.length) { manual = false; somar(); } });
  sugerir($('[data-procurar]', el), async q => (await api('estoque/achar?q=' + encodeURIComponent(q))).map(p => ({ ...p, titulo: p.nome, detalhe: `${reais(p.preco)} · ${quantas(p.estoque)}` })), p => { $('[data-procurar]', el).value = ''; por(p); }, 1);
  $('[data-procurar]', el).addEventListener('keydown', e => { if (e.key === 'Enter' && !e.ctrlKey) e.preventDefault(); });
  escolhidas(); somar(); atualizar();
  return { atualizar, ler: () => ({ pecas, ...obra(), valor: campo.value, valorManual: manual }) };
}
