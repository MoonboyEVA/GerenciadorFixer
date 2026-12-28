import { $, $$, api, avisar, folha, h, icone, perguntar, pintar, plural, quando, reais, tentar } from './util.js';
import { exportar, importar } from './troca.js';

const FILTROS = { todos: 'Todos', acabando: 'Acabando', zerados: 'Zerados' };
const MOVS = { entrada: 'Entrada', saida: 'Saída', contagem: 'Contagem', acerto: 'Acerto no SMB', venda: 'Venda', conserto: 'Usado em conserto', devolucao: 'Voltou para o estoque' };

let raiz = null, filtro = 'todos', grupo = '', marca = '', busca = '', limite = 80, atual = null, dados = null, vez = 0, vezFicha = 0;
const campo = v => (v / 100).toFixed(2).replace('.', ',');
const numero = n => Number(n).toLocaleString('pt-BR');
const nivel = p => p.servico ? '' : p.estoque <= 0 ? 'falhou' : p.estoque <= Math.max(p.minimo, 1) ? 'conserto' : 'pronto';

export function abrirProduto(id) { atual = id; busca = grupo = marca = ''; filtro = 'todos'; limite = 80; dispatchEvent(new CustomEvent('ir', { detail: 'estoque' })); }
const avisarIr = (nome, detail) => dispatchEvent(new CustomEvent(nome, { detail }));
export const recarregarEstoque = () => raiz?.isConnected ? Promise.all([buscar(), abrir()]) : null;

export async function telaEstoque(el) {
  raiz = el;
  pintar(el, h`<div class="pagina estoque">
    <div class="topo"><h1>Estoque</h1><button class="botao" data-importar>Importar</button><button class="botao" data-exportar>Exportar</button><button class="botao azul" data-novo>${icone('mais', 'p')}Novo produto</button></div>
    <div class="duas"><div class="coluna">
        <div class="segmentos" data-filtros>${Object.entries(FILTROS).map(([k, n]) => h`<button data-filtro="${k}" aria-pressed="${k === filtro}">${n}</button>`)}</div>
        <label class="busca">${icone('busca', 'p')}<input type="search" placeholder="Produto, marca ou código" value="${busca}" aria-label="Buscar"></label>
        <div class="escolhas-lista"><select data-grupo aria-label="Grupo"></select><select data-marca aria-label="Marca"></select></div>
        <p class="nota resumo-lista" data-resumo></p>
        <div class="rola" data-lista></div></div>
      <div class="coluna"><div class="rola" data-ficha></div></div></div></div>`);
  $('[data-exportar]', el).onclick = exportar;
  $('[data-importar]', el).onclick = () => importar(dados?.smb, recarregarEstoque);
  $('[data-novo]', el).onclick = () => formulario();
  $('[data-filtros]', el).onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    filtro = b.dataset.filtro; limite = 80;
    $$('[data-filtro]', el).forEach(x => x.setAttribute('aria-pressed', x === b));
    tentar(buscar);
  };
  let espera;
  $('input[type=search]', el).oninput = e => { busca = e.target.value; limite = 80; clearTimeout(espera); espera = setTimeout(() => tentar(buscar), 120); };
  $('[data-grupo]', el).onchange = e => { grupo = e.target.value; limite = 80; tentar(buscar); };
  $('[data-marca]', el).onchange = e => { marca = e.target.value; limite = 80; tentar(buscar); };
  $('[data-lista]', el).onclick = e => {
    if (e.target.closest('[data-mais]')) { limite += 300; return tentar(buscar); }
    const b = e.target.closest('[data-id]');
    if (!b) return;
    atual = Number(b.dataset.id);
    $$('[data-id]', el).forEach(x => x.setAttribute('aria-current', x === b));
    $('[data-ficha]', el).scrollTop = 0;
    tentar(abrir);
  };
  await Promise.all([buscar(), abrir()]);
}

async function buscar() {
  const minha = ++vez, r = await api(`estoque?filtro=${filtro}&limite=${limite}&${new URLSearchParams({ q: busca, grupo, marca })}`);
  if (minha === vez) { dados = r; listaProdutos(); }
}
async function abrir() {
  const minha = ++vezFicha, p = atual && await api('estoque/' + atual).catch(() => null);
  if (minha === vezFicha) fichaProduto(p);
}

const mais = () => dados.mais && h`<button class="botao largo" data-mais>Mostrar mais</button>`;
const opcoes = (todos, lista, atual) => h`<option value="">${todos}</option>${lista.map(g => h`<option value="${g.nome}" ${g.nome === atual && 'selected'}>${g.nome} (${g.n})</option>`)}`;
function listaProdutos() {
  pintar($('[data-grupo]', raiz), opcoes('Todos os grupos', dados.grupos, grupo));
  pintar($('[data-marca]', raiz), opcoes('Todas as marcas', dados.marcas, marca));
  $('[data-resumo]', raiz).textContent = `${plural(dados.produtos, 'produto', 'produtos')}, ${numero(dados.unidades)} unidades. ${dados.acabando} acabando, ${dados.zerados} zerados.`;
  pintar($('[data-lista]', raiz), dados.lista.length ? h`<div class="grupo">${dados.lista.map(p => h`<button class="item" data-id="${p.id}" aria-current="${p.id === atual}">
      <span class="meio"><b>${p.nome}</b><small>${[p.grupo, p.marca, reais(p.preco)].filter(Boolean).join(' · ')}</small></span>${p.servico ? h`<span class="selo">Serviço</span>` : h`<span class="selo ${nivel(p)}">${numero(p.estoque)}</span>`}</button>`)}</div>${mais()}`
    : h`<p class="nota">${busca.trim() || grupo || marca || filtro !== 'todos' ? 'Nada encontrado.' : 'Nenhum produto ainda. Cadastre em Novo produto ou use Importar.'}</p>`);
}
const linha = (nome, v) => v && h`<div class="item">${nome}<span class="valor">${v}</span></div>`;
function fichaProduto(p) {
  const el = $('[data-ficha]', raiz);
  if (!p) return pintar(el, h`<div class="vazio">${icone('estoque')}<h2>Escolha um produto</h2><p>A quantidade, o preço e o histórico aparecem aqui.</p></div>`);
  pintar(el, h`<div class="ficha"><header><div><h2>${p.nome}</h2><p>Código ${p.codigo} · ${p.grupo}</p></div>
      <div class="pes"><button class="botao" data-editar>Corrigir</button>${!p.servico && h`<button class="botao perigo" data-tirar>Retirar</button>`}</div></header>
    ${!p.servico && h`<div class="grupo saldo"><div><span>Em estoque</span><b class="${nivel(p)}">${numero(p.estoque)}</b></div>
      <div class="pes"><button class="botao" data-mover="saida">${icone('menos', 'p')}Saiu</button><button class="botao azul" data-mover="entrada">${icone('mais', 'p')}Entrou</button><button class="botao" data-mover="contagem">Contar</button></div></div>`}
    <div class="grupo">${linha('Preço de venda', reais(p.preco))}${linha('Código de barras', p.barras)}${linha('Marca', p.marca)}${linha('Fornecedor', p.fornecedor)}${linha('Quantidade mínima', p.minimo > 0 && p.minimo)}
      ${linha('Já vendidos', p.vendidos ? `${numero(p.vendidos)}, último ${quando(p.ultimaVenda)}` : '')}</div>
    ${p.movs.length > 0 && h`<p class="rotulo">Histórico</p><div class="grupo">${p.movs.map(m => { const c = h`<span class="meio"><b>${MOVS[m.tipo] ?? m.tipo}${m.venda && ' nº ' + m.obs}</b><small>${[m.tipo === 'acerto' ? new Date(m.em).toLocaleDateString('pt-BR') : quando(m.em), !m.venda && m.obs !== 'Ajuste de estoque' && m.obs, m.saldo != null && m.tipo !== 'acerto' && `ficou ${numero(m.saldo)}`].filter(Boolean).join(' · ')}</small></span><span class="valor">${m.qtd > 0 && '+'}${numero(m.qtd)}</span>`;
      return m.venda || m.ticket ? h`<button class="item" data-venda="${m.venda}" data-os="${m.os}" data-ticket="${m.ticket}">${c}</button>` : h`<div class="item">${c}</div>`; })}</div>`}</div>`);
  el.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.mover) mover(p, b.dataset.mover);
    if (b.dataset.ticket) avisarIr('ver-ticket', Number(b.dataset.ticket));
    else if (b.dataset.venda) avisarIr(b.dataset.os ? 'ver-antigo' : 'ver-venda', Number(b.dataset.venda));
    if ('editar' in b.dataset) formulario(p);
    if ('tirar' in b.dataset) retirar(p);
  };
}

/** Folha com formulário: mostra o erro nela mesma e não salva duas vezes. */
function folhaForm(titulo, miolo, salvar) {
  const d = folha(h`<form novalidate><div class="barra"><button type="button" class="link" data-fechar>Cancelar</button><h2>${titulo}</h2><button class="link forte">Salvar</button></div>
    <div class="conteudo"><p class="erro" role="alert"></p>${miolo}</div></form>`, 'folha baixa'), f = $('form', d);
  f.onsubmit = async e => {
    e.preventDefault();
    const b = $('.forte', d);
    if (b.disabled) return;
    b.disabled = true;
    try { await salvar(f); d.close(); await recarregarEstoque(); } catch (erro) { $('.erro', d).textContent = erro.message; b.disabled = false; }
  };
  $('[autofocus]', d)?.select();
  return d;
}
function mover(p, como) {
  const conta = como === 'contagem';
  folhaForm({ entrada: 'Entrou no estoque', saida: 'Saiu do estoque', contagem: 'Contar estoque' }[como], h`<p class="rotulo">${p.nome}. Tem ${numero(p.estoque)}.</p><div class="grupo">
      <label class="item">${conta ? 'Quantos tem de verdade' : 'Quantidade'}<input name="qtd" inputmode="numeric" maxlength="6" autocomplete="off" value="${conta ? '' : 1}" autofocus></label>
      <label class="item">Observação<input name="obs" maxlength="200" autocomplete="off" placeholder="Se quiser"></label></div>`,
    async f => { const r = await api(`estoque/${p.id}/mover`, { tipo: como, qtd: f.qtd.value, obs: f.obs.value }); avisar(`Agora tem ${numero(r.estoque)}`); });
}
function formulario(p) {
  const c = (rotulo, nome, v, o = '') => h`<label class="item">${rotulo}<input name="${nome}" value="${v ?? ''}" maxlength="120" autocomplete="off" placeholder="${o}" ${nome === 'nome' && 'autofocus'} ${nome === 'grupo' && 'list="grupos-estoque"'}></label>`;
  folhaForm(p ? 'Corrigir produto' : 'Novo produto', h`<div class="grupo">${c('Nome', 'nome', p?.nome, 'Nome do produto')}${c('Grupo', 'grupo', p?.grupo ?? grupo, 'Capas, Telas...')}${c('Preço de venda', 'preco', p && campo(p.preco), 'R$')}${c('Código de barras', 'barras', p?.barras, 'Se quiser')}${c('Marca', 'marca', p?.marca, 'Se quiser')}${c('Fornecedor', 'fornecedor', p?.fornecedor, 'Se quiser')}${c('Avisar quando tiver só', 'minimo', p?.minimo ?? 1)}${!p && c('Quantidade agora', 'estoque', 0)}</div>
      <datalist id="grupos-estoque">${(dados?.grupos ?? []).map(g => h`<option value="${g.nome}">`)}</datalist>`,
    async f => { const r = await api('estoque' + (p ? '/' + p.id : ''), Object.fromEntries(new FormData(f)), p ? 'PUT' : 'POST'); atual = r.id; avisar(p ? 'Produto corrigido' : 'Produto cadastrado'); });
}
async function retirar(p) {
  if (!await perguntar({ titulo: 'Retirar este produto?', texto: `${p.nome} sai da lista. O histórico continua guardado.`, sim: 'Retirar', perigo: true })) return;
  if (await tentar(() => api('estoque/' + p.id, {}, 'DELETE'))) { atual = null; await recarregarEstoque(); avisar('Produto retirado', false, { texto: 'Desfazer', fn: () => tentar(async () => { await api(`estoque/${p.id}/voltar`, {}); atual = p.id; await recarregarEstoque(); }) }); }
}
