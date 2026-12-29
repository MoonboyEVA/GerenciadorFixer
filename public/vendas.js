import { $, $$, api, avisar, fone, h, icone, mascarar, perguntar, pintar, quando, reais, sugerir, sugerirCliente, tentar } from './util.js';
import { imprimirRecibo } from './comprovante.js';

export const FORMAS = ['Dinheiro', 'PIX', 'Débito', 'Crédito', 'Outro'];
export const SITUACOES = { paga: '', cancelada: 'Cancelada', aberta: 'Não faturada', 'sem-valor': 'Sem valor' };
const PARTES = { vender: 'Vender', historico: 'Histórico' }, FILTROS = { hoje: 'Hoje', todas: 'Todas', canceladas: 'Canceladas' };
const numero = n => Number(n).toLocaleString('pt-BR');
const texto = c => c ? (c / 100).toFixed(2).replace('.', ',') : '';
/** "25", "25,5" ou "1.250,00" em centavos. NaN se não for valor. */
function centavos(v) {
  let t = String(v).replace(/R\$|\s/g, '');
  if (!t) return 0;
  if (t.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  return /^\d{1,7}(\.\d{0,2})?$/.test(t) ? Math.round(Number(t) * 100) : NaN;
}

let raiz = null, parte = 'vender', filtro = 'hoje', busca = '', limite = 80, atual = null, dados = null, vez = 0, vezFicha = 0, ocupado = false, feita = null;
const vazio = () => ({ chave: crypto.randomUUID(), itens: [], desconto: '', forma: '', recebido: '', dividir: false, partes: {}, cliente: { nome: '', telefone: '' } });
let c = vazio();
try { c = { ...c, ...JSON.parse(localStorage.getItem('venda-aberta')) }; } catch {}
const guardar = () => localStorage.setItem('venda-aberta', JSON.stringify(c));

const irPara = () => dispatchEvent(new CustomEvent('ir', { detail: 'vendas' }));
export function abrirVenda(id) { parte = 'historico'; filtro = 'todas'; busca = ''; limite = 80; atual = id; irPara(); }
export function novaVenda(cliente) { parte = 'vender'; feita = null; if (cliente) { c.cliente = { id: cliente.id, nome: cliente.nome, telefone: cliente.telefone ?? '' }; guardar(); } irPara(); }
export const recarregarVendas = () => raiz?.isConnected && parte === 'historico' ? Promise.all([buscar(), abrir()]) : null;

export async function telaVendas(el) {
  raiz = el;
  const v = parte === 'vender';
  pintar(el, h`<div class="pagina vendas"><div class="topo"><h1>Vendas</h1><div class="segmentos" data-partes>${Object.entries(PARTES).map(([k, n]) => h`<button data-parte="${k}" aria-pressed="${k === parte}">${n}</button>`)}</div></div>
    ${v ? h`<div class="duas balcao"><div class="coluna"><label class="busca grande">${icone('busca', 'p')}<input data-produto placeholder="Produto, código ou leitor de barras" autocomplete="off" aria-label="Adicionar produto"></label><div class="rola" data-itens></div></div>
        <div class="coluna"><div class="rola" data-pagar></div></div></div>`
    : h`<div class="duas"><div class="coluna"><div class="segmentos" data-filtros>${Object.entries(FILTROS).map(([k, n]) => h`<button data-filtro="${k}" aria-pressed="${k === filtro}">${n}</button>`)}</div>
        <label class="busca">${icone('busca', 'p')}<input type="search" placeholder="Cliente, produto ou nº" value="${busca}" aria-label="Buscar venda"></label><p class="nota resumo-lista" data-resumo></p><div class="rola" data-lista></div></div>
        <div class="coluna"><div class="rola" data-ficha></div></div></div>`}</div>`);
  $('[data-partes]', el).onclick = e => { const k = e.target.closest('button')?.dataset.parte; if (k && k !== parte) { parte = k; feita = null; tentar(() => telaVendas(el)); } };
  if (v) { ligarBalcao(); setTimeout(() => el.isConnected && $('[data-produto]', el)?.focus(), 60); return; }
  $('[data-filtros]', el).onclick = e => { const b = e.target.closest('button'); if (!b) return; filtro = b.dataset.filtro; limite = 80; $$('[data-filtro]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); tentar(buscar); };
  let espera;
  $('input[type=search]', el).oninput = e => { busca = e.target.value; limite = 80; clearTimeout(espera); espera = setTimeout(() => tentar(buscar), 120); };
  $('[data-lista]', el).onclick = e => {
    if (e.target.closest('[data-mais]')) { limite += 300; return tentar(buscar); }
    const b = e.target.closest('[data-id]');
    if (b) { atual = Number(b.dataset.id); $$('[data-id]', el).forEach(x => x.setAttribute('aria-current', x === b)); tentar(abrir); }
  };
  await Promise.all([buscar(), abrir()]);
}

/* ---------- Vender ---------- */
const soma = () => c.itens.reduce((s, i) => s + i.qtd * i.unitario, 0);
const total = () => Math.max(0, soma() - (centavos(c.desconto) || 0));
function pagamentos() {
  if (c.dividir) return FORMAS.map(f => ({ forma: f, valor: centavos(c.partes[f] ?? '') })).filter(p => p.valor !== 0);
  if (!c.forma) return [];
  return [{ forma: c.forma, valor: c.forma === 'Dinheiro' && c.recebido ? centavos(c.recebido) : total() }];
}
function por(p) {
  const ja = c.itens.find(i => i.produto === p.id && i.unitario === p.preco);
  if (ja) ja.qtd++; else c.itens.push({ produto: p.id, nome: p.nome, estoque: p.estoque, qtd: 1, unitario: p.preco });
  feita = null;
  pintarItens(); pintarPagar();
}
function ligarBalcao() {
  const campo = $('[data-produto]', raiz), achar = q => api('estoque/achar?q=' + encodeURIComponent(q.trim()));
  const linha = p => ({ ...p, titulo: p.nome, detalhe: `${reais(p.preco)} · ${p.estoque > 0 ? 'tem ' + p.estoque : 'zerado'}` });
  // Enter sem escolher: código ou leitor de barras entram direto; por nome, só se houver um único resultado.
  campo.addEventListener('keydown', async e => {
    if (e.key !== 'Enter' || $('.sugestoes [aria-current=true]', raiz)) return;
    e.preventDefault();
    const q = campo.value.trim();
    if (!q) return;
    const r = await tentar(() => achar(q));
    if (!r || campo.value.trim() !== q) return;
    if (r[0]?.exato || r.length === 1) { campo.value = ''; por(r[0]); }
    else avisar(r.length ? 'Escolha um dos produtos da lista' : 'Produto não encontrado', !r.length);
  });
  sugerir(campo, async q => (await achar(q)).map(linha), p => { campo.value = ''; por(p); }, 1);
  const itens = $('[data-itens]', raiz);
  itens.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('avulso' in b.dataset) { c.itens.push({ produto: null, nome: '', qtd: 1, unitario: 0 }); pintarItens(); pintarPagar(); return $$('[data-nome]', itens).at(-1)?.focus(); }
    const n = Number(b.closest('[data-n]')?.dataset.n), i = c.itens[n];
    if (!i) return;
    if (b.dataset.qtd) i.qtd += Number(b.dataset.qtd);
    if ('tirar' in b.dataset || i.qtd < 1) c.itens.splice(n, 1);
    pintarItens(); pintarPagar();
  };
  itens.oninput = e => {
    const i = c.itens[e.target.closest('.linha-venda')?.dataset.n];
    if (!i) return;
    if ('nome' in e.target.dataset) i.nome = e.target.value;
    if ('preco' in e.target.dataset) { const v = centavos(e.target.value); e.target.classList.toggle('ruim', Number.isNaN(v)); i.unitario = v || 0; }
    somar();
  };
  pintarItens(); pintarPagar();
}
function pintarItens() {
  guardar();
  pintar($('[data-itens]', raiz), h`${c.itens.length ? h`<div class="grupo">${c.itens.map((i, n) => h`<div class="item linha-venda" data-n="${n}">
      <span class="meio">${i.produto == null ? h`<input data-nome value="${i.nome}" placeholder="Nome do item" maxlength="120" aria-label="Nome do item">` : h`<b>${i.nome}</b>`}<small class="${i.produto != null && i.qtd > i.estoque && 'atrasado'}">${i.produto == null ? 'Fora do estoque' : i.qtd > i.estoque ? `Só tem ${Math.max(0, i.estoque)}` : `Tem ${i.estoque}`}</small></span>
      <span class="contador"><button class="redondo" data-qtd="-1" aria-label="Menos um">${icone('menos', 'p')}</button><b>${i.qtd}</b><button class="redondo" data-qtd="1" aria-label="Mais um">${icone('mais', 'p')}</button></span>
      <label class="preco">R$<input data-preco data-reais="sem" value="${texto(i.unitario)}" placeholder="0,00" inputmode="decimal" maxlength="12" aria-label="Preço de cada"></label>
      <b class="dinheiro" data-soma>${reais(i.qtd * i.unitario)}</b><button class="redondo pequeno" data-tirar aria-label="Tirar">${icone('x', 'p')}</button></div>`)}</div>`
    : h`<div class="vazio curto">${icone('vendas')}<h2>Nenhum produto ainda</h2><p>Escreva o nome ou o código ali em cima.</p></div>`}
    <button class="link" data-avulso>Adicionar item fora do estoque</button>`);
}
function pintarPagar() {
  const el = $('[data-pagar]', raiz);
  if (feita) {
    pintar(el, h`<div class="grupo pronta"><p>Venda nº ${feita.numero}</p><b class="grande">${reais(feita.valor)}</b><p>${feita.pagamento}</p>${feita.troco > 0 && h`<p class="troco">Troco: <b>${reais(feita.troco)}</b></p>`}</div>
      <button class="botao azul largo" data-nova>Nova venda</button><div class="pes dois"><button class="botao" data-recibo>Imprimir recibo</button><button class="botao perigo" data-desfazer>Cancelar venda</button></div>`);
    $('[data-nova]', el).onclick = () => { feita = null; pintarPagar(); $('[data-produto]', raiz).focus(); };
    $('[data-recibo]', el).onclick = () => imprimirRecibo(feita);
    $('[data-desfazer]', el).onclick = () => cancelar(feita, () => { feita = null; pintarPagar(); });
    return;
  }
  pintar(el, h`<form novalidate><div class="grupo total"><span>Total</span><b class="grande" data-total></b></div>
    <p class="rotulo">Pagamento</p><div class="fichas formas">${FORMAS.map(f => h`<button type="button" data-forma="${f}" aria-pressed="${!c.dividir && c.forma === f}">${f}</button>`)}<button type="button" data-dividir aria-pressed="${c.dividir}">Dividir</button></div>
    ${c.dividir ? h`<div class="grupo">${FORMAS.map(f => h`<label class="item">${f}<input data-reais data-parte-de="${f}" value="${c.partes[f] ?? ''}" placeholder="R$" inputmode="decimal" autocomplete="off" maxlength="18"></label>`)}</div>`
      : c.forma === 'Dinheiro' && h`<div class="grupo"><label class="item">Recebido<input name="recebido" data-reais value="${c.recebido}" placeholder="Valor certo" inputmode="decimal" autocomplete="off" maxlength="18"></label></div>`}
    <p class="nota nota-apos" data-conta aria-live="polite"></p>
    <div class="grupo"><label class="item">Desconto<input name="desconto" data-reais value="${c.desconto}" placeholder="R$" inputmode="decimal" autocomplete="off" maxlength="18"></label></div>
    <p class="rotulo">Cliente, se quiser</p><div class="grupo"><label class="item">Nome<input name="nome" value="${c.cliente.nome}" placeholder="Balcão" autocomplete="off" maxlength="120"></label>
      <label class="item">Telefone<input name="telefone" value="${c.cliente.telefone ? /^\d+$/.test(c.cliente.telefone) ? fone(c.cliente.telefone) : c.cliente.telefone : ''}" placeholder="(00) 00000-0000" inputmode="tel" autocomplete="off"></label></div>
    <button class="botao verde largo" data-finalizar title="F9"></button>${c.itens.length > 0 && h`<button type="button" class="link perigo centro" data-limpar>Limpar tudo</button>`}</form>`);
  const f = $('form', el);
  el.oninput = e => {
    const t = e.target;
    if (t.dataset.parteDe) c.partes[t.dataset.parteDe] = t.value;
    if (['desconto', 'recebido'].includes(t.name)) c[t.name] = t.value;
    if (['nome', 'telefone'].includes(t.name)) { c.cliente = { nome: f.nome.value, telefone: f.telefone.value }; }
    somar();
  };
  mascarar(f.telefone, 'fone');
  sugerirCliente(f.nome, x => { c.cliente = { nome: x.nome, telefone: x.telefone }; f.nome.value = x.nome; f.telefone.value = fone(x.telefone); guardar(); });
  $('.formas', f).onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    c.dividir = 'dividir' in b.dataset ? !c.dividir : false;
    if (b.dataset.forma) c.forma = b.dataset.forma;
    pintarPagar();
    $(c.dividir ? '[data-parte-de]' : '[name=recebido]', el)?.focus();
  };
  f.onsubmit = e => { e.preventDefault(); finalizar(); };
  if (c.itens.length) $('[data-limpar]', f).onclick = async () => { if (await perguntar({ titulo: 'Limpar esta venda?', texto: 'Os produtos saem da lista. O estoque não muda.', sim: 'Limpar', perigo: true })) { c = vazio(); pintarItens(); pintarPagar(); } };
  somar();
}
function somar() {
  guardar();
  const el = $('[data-pagar]', raiz), t = total(), pagos = pagamentos(), entrou = pagos.reduce((s, p) => s + p.valor, 0);
  $$('.linha-venda', raiz).forEach(l => { const i = c.itens[l.dataset.n]; if (i) $('[data-soma]', l).textContent = reais(i.qtd * i.unitario); });
  if (!$('[data-total]', el)) return;
  $('[data-total]', el).textContent = reais(t);
  const conta = $('[data-conta]', el), falta = t - entrou, dinheiro = pagos.find(p => p.forma === 'Dinheiro')?.valor ?? 0;
  const ruim = Number.isNaN(centavos(c.desconto)) ? 'Confira o desconto' : (centavos(c.desconto) || 0) > soma() ? 'O desconto é maior que a venda' : Number.isNaN(entrou) ? 'Confira os valores do pagamento' : '';
  conta.textContent = ruim || (!pagos.length || !c.itens.length ? '' : falta > 0 ? `Falta ${reais(falta)}` : falta < 0 ? -falta <= dinheiro ? `Troco: ${reais(-falta)}` : `Passou ${reais(-falta)}` : '');
  conta.classList.toggle('destaque', !ruim && falta < 0 && -falta <= dinheiro);
  const b = $('[data-finalizar]', el);
  b.disabled = ocupado || !c.itens.length || !!ruim || (t > 0 && (!pagos.length || falta > 0 || (falta < 0 && -falta > dinheiro)));
  b.textContent = c.itens.length ? `Finalizar ${reais(t)}` : 'Finalizar';
}
export const finalizarPelaTecla = () => { const b = raiz?.isConnected && $('[data-finalizar]', raiz); if (b && !b.disabled) finalizar(); };
async function finalizar() {
  if (ocupado) return;
  const conta = new Map();
  for (const i of c.itens) if (i.produto != null) conta.set(i.produto, (conta.get(i.produto) ?? 0) + i.qtd);
  const sem = c.itens.find(i => conta.get(i.produto) > i.estoque);
  if (sem && !await perguntar({ titulo: 'Vender mesmo assim?', texto: `O estoque diz que ${sem.estoque > 0 ? 'só tem ' + sem.estoque : 'não tem mais'} de ${sem.nome}. A quantidade vai ficar negativa até alguém contar.`, sim: 'Vender' })) return;
  ocupado = true; somar();
  const r = await tentar(() => api('vendas', { chave: c.chave, itens: c.itens, desconto: centavos(c.desconto), pagamentos: total() ? pagamentos() : [], cliente: c.cliente, semEstoque: !!sem }));
  ocupado = false;
  if (!r) { // o estoque pode ter mudado desde que o produto entrou na lista
    for (const i of c.itens) if (i.produto != null) i.estoque = (await api('estoque/' + i.produto).catch(() => i)).estoque;
    pintarItens(); return somar();
  }
  c = vazio(); feita = r;
  if (raiz.isConnected && parte === 'vender') { pintarItens(); pintarPagar(); $('[data-nova]', raiz)?.focus(); } else guardar();
}
async function cancelar(v, depois) {
  if (!await perguntar({ titulo: 'Cancelar esta venda?', texto: `Os produtos voltam para o estoque e ${reais(v.valor)} saem do Faturamento.`, sim: 'Cancelar venda', nao: 'Voltar', perigo: true })) return;
  if (await tentar(() => api(`vendas/${v.id}/cancelar`, {}))) { avisar('Venda cancelada'); depois(); }
}

/* ---------- Histórico ---------- */
export const itemVenda = (v, escolhida) => h`<button class="item" data-id="${v.id}" aria-current="${v.id === escolhida}"><span class="meio"><b>${v.os ? v.aparelho || 'Serviço' : v.item || 'Venda sem itens'}${!v.os && v.itens > 1 && ` e mais ${v.itens - 1}`}</b><small>${[v.cliente, v.os && 'OS ' + v.os, quando(v.em), SITUACOES[v.situacao]].filter(Boolean).join(' · ')}</small></span><b class="dinheiro ${v.situacao !== 'paga' && 'apagado'}">${reais(v.valor)}</b></button>`;
async function buscar() {
  const minha = ++vez, r = await api(`vendas?filtro=${filtro}&limite=${limite}&q=${encodeURIComponent(busca)}`);
  if (minha !== vez || parte !== 'historico') return;
  dados = r;
  $('[data-resumo]', raiz).textContent = `${numero(r.n)} ${r.n === 1 ? 'venda' : 'vendas'}${filtro === 'canceladas' ? '' : `. Entrou ${reais(r.total)}`}`;
  pintar($('[data-lista]', raiz), r.lista.length ? h`<div class="grupo">${r.lista.map(v => itemVenda(v, atual))}</div>${r.mais && h`<button class="botao largo" data-mais>Mostrar mais</button>`}` : h`<p class="nota">${busca.trim() ? 'Nada encontrado.' : filtro === 'hoje' ? 'Nenhuma venda hoje ainda.' : 'Nada aqui.'}</p>`);
}
async function abrir() {
  const minha = ++vezFicha, id = atual, v = id && await api('vendas/' + id).catch(() => null);
  if (minha !== vezFicha || parte !== 'historico') return;
  const el = $('[data-ficha]', raiz);
  if (!v) return pintar(el, h`<div class="vazio">${icone('vendas')}<h2>Escolha uma venda</h2><p>Os produtos e o pagamento aparecem aqui.</p></div>`);
  fichaVenda(el, v);
}
const linha = (nome, v) => v && h`<div class="item">${nome}<span class="valor">${v}</span></div>`;
/** Serve para as vendas daqui, as do SMB e as ordens de serviço antigas. acoes: botões do cabeçalho. */
export function fichaVenda(el, v, acoes) {
  const minha = !v.smb && v.situacao === 'paga';
  pintar(el, h`<div class="ficha"><header><div><h2>${v.os ? v.aparelho || 'Serviço' : 'Venda nº ' + v.numero}</h2><p>${[v.os && 'OS ' + v.os, quando(v.em), SITUACOES[v.situacao], v.smb && 'Do SMB'].filter(Boolean).join(' · ')}</p></div>
      <div class="pes">${acoes}${(v.situacao === 'paga' || v.os && v.situacao !== 'cancelada') && h`<button class="botao" data-recibo>Imprimir</button>`}${minha && h`<button class="botao perigo" data-cancelar>Cancelar</button>`}</div></header>
    <div class="grupo">${linha(v.situacao === 'paga' ? 'Recebido' : 'Valor', reais(v.valor))}${linha('Desconto', v.desconto > 0 && reais(v.desconto))}
      ${v.pagamentos.length > 1 ? v.pagamentos.map(p => linha(p.forma, reais(p.valor))) : linha('Pagamento', v.pagamento)}${linha('Troco', v.troco > 0 && reais(v.troco))}
      ${v.cliente && (v.cliente_id ? h`<button class="item" data-cliente>Cliente<span class="valor">${v.cliente}</span>${icone('seta', 'p seta')}</button>` : linha('Cliente', v.cliente))}${linha('Telefone', v.telefone && fone(v.telefone))}${linha('Quem atendeu', v.usuario)}</div>
    ${v.problema && h`<p class="rotulo">Problema</p><div class="grupo descricao">${v.problema}</div>`}${v.servico && h`<p class="rotulo">Observações</p><div class="grupo descricao">${v.servico}</div>`}
    ${v.itens.length > 0 && h`<p class="rotulo">Itens</p><div class="grupo">${v.itens.map(i => h`<button class="item" data-ver-produto="${i.produto ?? ''}" ${!i.produto && 'disabled'}><span class="meio"><b>${i.nome}</b><small>${numero(i.qtd)} x ${reais(i.unitario)}</small></span><b class="dinheiro">${reais(i.total)}</b></button>`)}</div>`}</div>`);
  el.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.verProduto) dispatchEvent(new CustomEvent('ver-produto', { detail: Number(b.dataset.verProduto) }));
    if ('cliente' in b.dataset) dispatchEvent(new CustomEvent('ver-cliente', { detail: v.cliente_id }));
    if ('recibo' in b.dataset) imprimirRecibo(v);
    if ('cancelar' in b.dataset) cancelar(v, recarregarVendas);
  };
}
