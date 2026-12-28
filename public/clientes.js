import { $, $$, api, avisar, cpf, folha, fone, h, icone, mascarar, perguntar, pintar, plural, quando, reais, tentar } from './util.js';
import { abrirConversa } from './conversas.js';
import { abrirAntigo, abrirTicket, formulario as novoTicket, selo } from './tickets.js';
import { abrirVenda, itemVenda, novaVenda } from './vendas.js';

let raiz = null, busca = '', limite = 80, atual = null, vez = 0, vezFicha = 0;
export function abrirCliente(id) { atual = id; busca = ''; dispatchEvent(new CustomEvent('ir', { detail: 'clientes' })); }
export const recarregarClientes = () => raiz?.isConnected ? Promise.all([buscar(), abrir()]) : null;

export async function telaClientes(el) {
  raiz = el;
  pintar(el, h`<div class="pagina"><div class="topo"><h1>Clientes</h1><button class="botao azul" data-novo>${icone('mais', 'p')}Novo cliente</button></div>
    <div class="duas"><div class="coluna"><label class="busca">${icone('busca', 'p')}<input type="search" placeholder="Nome, telefone ou CPF" value="${busca}" aria-label="Buscar cliente"></label><p class="nota resumo-lista" data-resumo></p><div class="rola" data-lista></div></div>
      <div class="coluna"><div class="rola" data-ficha></div></div></div></div>`);
  $('[data-novo]', el).onclick = () => formulario();
  let espera;
  $('input[type=search]', el).oninput = e => { busca = e.target.value; limite = 80; clearTimeout(espera); espera = setTimeout(() => tentar(buscar), 120); };
  $('[data-lista]', el).onclick = e => {
    if (e.target.closest('[data-mais]')) { limite += 300; return tentar(buscar); }
    const b = e.target.closest('[data-id]');
    if (b) { atual = Number(b.dataset.id); $$('[data-lista] [data-id]', el).forEach(x => x.setAttribute('aria-current', x === b)); $('[data-ficha]', el).scrollTop = 0; tentar(abrir); }
  };
  await Promise.all([buscar(), abrir()]);
}
async function buscar() {
  const minha = ++vez, r = await api(`pessoas?limite=${limite}&q=${encodeURIComponent(busca)}`);
  if (minha !== vez) return;
  $('[data-resumo]', raiz).textContent = plural(r.total, 'cliente', 'clientes');
  pintar($('[data-lista]', raiz), r.lista.length ? h`<div class="grupo">${r.lista.map(p => h`<button class="item" data-id="${p.id}" aria-current="${p.id === atual}"><span class="meio"><b>${p.nome}</b><small>${p.telefone ? fone(p.telefone) : 'Sem telefone'}</small></span></button>`)}</div>${r.mais && h`<button class="botao largo" data-mais>Mostrar mais</button>`}`
    : h`<p class="nota">${busca.trim() ? 'Nada encontrado.' : 'Quem for atendido entra aqui sozinho.'}</p>`);
}
async function abrir() {
  const minha = ++vezFicha, p = atual && await api('pessoas/' + atual).catch(() => null), el = $('[data-ficha]', raiz);
  if (minha !== vezFicha) return;
  if (!p) return pintar(el, h`<div class="vazio">${icone('clientes')}<h2>Escolha um cliente</h2><p>Os consertos e as compras dele aparecem aqui.</p></div>`);
  const os = p.vendas.filter(v => v.os), compras = p.vendas.filter(v => !v.os);
  pintar(el, h`<div class="ficha"><header><div><h2>${p.nome}</h2><p>${p.pago ? `Já pagou ${reais(p.pago)}` : 'Nenhum pagamento ainda'}</p></div><div class="pes"><button class="botao" data-editar>Corrigir</button><button class="botao perigo" data-tirar>Retirar</button></div></header>
    <div class="acoes"><button class="botao azul" data-ticket-novo>Novo ticket</button><button class="botao" data-vender>Vender</button>${p.telefone && h`<button class="botao" data-conversar>Conversar</button>`}</div>
    <div class="grupo">${[['Telefone', p.telefone && fone(p.telefone)], ['CPF', p.cpf && cpf(p.cpf)], ['No WhatsApp', p.contato]].map(([k, v]) => v && h`<div class="item">${k}<span class="valor copiavel">${v}</span></div>`)}</div>
    ${p.obs && h`<p class="rotulo">Observação</p><div class="grupo descricao">${p.obs}</div>`}
    ${p.tickets.length > 0 && h`<p class="rotulo">Tickets</p><div class="grupo">${p.tickets.map(t => h`<button class="item" data-ticket="${t.id}"><span class="meio"><b>${t.modelo}</b><small>${quando(t.criado_em)}</small></span>${selo(t.status)}</button>`)}</div>`}
    ${compras.length > 0 && h`<p class="rotulo">Compras</p><div class="grupo" data-compras>${compras.map(v => itemVenda({ ...v, cliente: '' }))}</div>`}
    ${os.length > 0 && h`<p class="rotulo">Consertos antigos</p><div class="grupo" data-antigos>${os.map(v => itemVenda({ ...v, cliente: '' }))}</div>`}</div>`);
  el.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.ticket) abrirTicket(Number(b.dataset.ticket));
    if (b.dataset.id) (b.closest('[data-antigos]') ? abrirAntigo : abrirVenda)(Number(b.dataset.id));
    if ('ticketNovo' in b.dataset) novoTicket(null, { nome: p.nome, cpf: p.cpf, telefone: p.telefone ? fone(p.telefone) : '' }, 'modelo');
    if ('vender' in b.dataset) novaVenda(p);
    if ('conversar' in b.dataset) abrirConversa(p.telefone);
    if ('editar' in b.dataset) formulario(p);
    if ('tirar' in b.dataset) retirar(p);
  };
}
function formulario(p) {
  const d = folha(h`<form novalidate><div class="barra"><button type="button" class="link" data-fechar>Cancelar</button><h2>${p ? 'Corrigir cliente' : 'Novo cliente'}</h2><button class="link forte">Salvar</button></div>
    <div class="conteudo"><p class="erro" role="alert"></p><div class="grupo"><label class="item">Nome<input name="nome" value="${p?.nome}" maxlength="120" autocomplete="off" placeholder="Nome completo" autofocus></label>
      <label class="item">Telefone<input name="telefone" value="${p?.telefone && fone(p.telefone)}" inputmode="tel" autocomplete="off" placeholder="(00) 00000-0000"></label><label class="item">CPF<input name="cpf" value="${p?.cpf && cpf(p.cpf)}" inputmode="numeric" autocomplete="off" placeholder="Se quiser"></label></div>
      <div class="grupo"><textarea class="texto baixo" name="obs" maxlength="1000" placeholder="Observação">${p?.obs}</textarea></div></div></form>`, 'folha baixa'), f = $('form', d);
  mascarar(f.telefone, 'fone'); mascarar(f.cpf, 'cpf');
  f.onsubmit = async e => {
    e.preventDefault();
    const b = $('.forte', d);
    if (b.disabled) return;
    b.disabled = true;
    try { const r = await api('pessoas' + (p ? '/' + p.id : ''), Object.fromEntries(new FormData(f)), p ? 'PUT' : 'POST'); atual = r.id; d.close(); avisar(p ? 'Cliente corrigido' : 'Cliente cadastrado'); await recarregarClientes(); }
    catch (erro) { $('.erro', d).textContent = erro.message; b.disabled = false; }
  };
}
async function retirar(p) {
  if (!await perguntar({ titulo: 'Retirar este cliente?', texto: `${p.nome} sai da lista. Tickets e compras continuam guardados.`, sim: 'Retirar', perigo: true })) return;
  if (await tentar(() => api('pessoas/' + p.id, {}, 'DELETE'))) { atual = null; await recarregarClientes(); avisar('Cliente retirado', false, { texto: 'Desfazer', fn: () => tentar(async () => { await api(`pessoas/${p.id}/voltar`, {}); atual = p.id; await recarregarClientes(); }) }); }
}
