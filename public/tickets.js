import { $, $$, api, avisar, cpf, folha, fone, h, icone, mascarar, perguntar, pintar, quando, reais, sugerirCliente, sugerirTexto, tentar } from './util.js';
import { imprimirComprovante } from './comprovante.js';
import { rascunho } from './rascunho.js';
import { galeria } from './anexos.js';
import { campoPrazo, mudarPrevisao } from './prazo.js';
import { abrirConversa, formContato } from './conversas.js';
import { registrarPagamento } from './pagamento.js';
import { campoOrcamento } from './orcamento.js';
import { mostrarPecas } from './pecas.js';
import { fichaVenda, itemVenda } from './vendas.js';
import { fazerTriagem, resumoTriagem } from './triagem.js';

export const PROBLEMAS = [
  'Troca de tela', 'Problema no conector da bateria', 'Troca de bateria', 'Conector de carga', 'Não liga', 'Não carrega',
  'Câmera', 'Alto-falante ou som', 'Microfone', 'Botões', 'Tampa traseira', 'Molhou ou oxidou', 'Wi-Fi ou sinal', 'Sistema ou software',
];
export const NOMES = { fila: 'Na fila', conserto: 'Em conserto', pronto: 'Pronto', entregue: 'Entregue' };
export const selo = s => h`<span class="selo ${s}">${NOMES[s]}</span>`;
const numero = id => 'Nº ' + String(id).padStart(4, '0');
export const atrasado = t => t.previsao && t.previsao < Date.now() && ['fila', 'conserto'].includes(t.status);

/** Dias desde o aviso de pronto, quando já passou da hora de o cliente buscar. */
const esquecido = t => { const d = t.status === 'pronto' && t.avisado_em ? Math.floor((Date.now() - t.avisado_em) / 864e5) : 0; return d >= 3 && d; };

let dados = { lista: [], mais: false }, limite = 60, filtro = 'abertos', busca = '', atual = null, aberto = null, raiz = null, vez = 0, antigo = null;

const EXTRAS = { atrasados: 'Atrasados', 'sem-valor': 'Sem valor' };
const FILTROS = { abertos: 'Abertos', fila: 'Fila', conserto: 'Conserto', pronto: 'Prontos', entregue: 'Entregues', antigos: 'SMB' };

export const filtrarPor = s => { filtro = s; busca = ''; atual = aberto = null; };
const ir = aba => dispatchEvent(new CustomEvent('ir', { detail: aba }));
/** O ticket escolhido, para a janela de conversas pedir à principal que o mostre. */
export const escolhido = () => atual;
export const abrirTicket = id => { filtro = 'abertos'; busca = ''; atual = id; aberto = null; ir('tickets'); };

/** Ordem de serviço que veio do programa antigo: só consulta. */
export const abrirAntigo = id => { filtro = 'antigos'; busca = ''; antigo = id; ir('tickets'); };

export const buscarTicket = () => { const c = raiz?.isConnected && $('input[type=search]', raiz); if (c) { c.focus(); c.select(); } };

export async function telaTickets(el) {
  raiz = el;
  limite = 60;
  pintar(el, h`<div class="pagina">
    <div class="topo"><h1>Tickets</h1><button class="botao azul" data-novo title="F2">${icone('mais', 'p')}Novo ticket</button></div>
    <div class="duas">
      <div class="coluna">
        <div class="segmentos" data-filtros>${Object.entries({ ...FILTROS, ...(filtro in EXTRAS && { [filtro]: EXTRAS[filtro] }) })
          .map(([k, n]) => h`<button data-filtro="${k}" aria-pressed="${k === filtro}">${n}</button>`)}</div>
        <label class="busca">${icone('busca', 'p')}<input type="search" title="F3" placeholder="Nome, CPF, telefone, aparelho ou nº" value="${busca}" aria-label="Buscar ticket"></label>
        <div class="rola" data-lista></div>
      </div>
      <div class="coluna"><div class="rola" data-ficha></div></div>
    </div></div>`);
  $('[data-novo]', el).onclick = () => formulario();
  $('[data-filtros]', el).onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    const trocou = (filtro === 'antigos') !== (b.dataset.filtro === 'antigos');
    filtro = b.dataset.filtro; limite = 60;
    if (trocou) tentar(abrir);
    $$('[data-filtro]', el).forEach(x => x.setAttribute('aria-pressed', x === b));
    tentar(buscar);
  };
  let espera;
  $('input[type=search]', el).oninput = e => { busca = e.target.value; limite = 60; clearTimeout(espera); espera = setTimeout(() => tentar(buscar), 120); };
  $('[data-lista]', el).onclick = e => {
    if (e.target.closest('[data-mais]')) { limite += 120; return tentar(buscar); }
    const b = e.target.closest('[data-id]');
    if (b) { if (filtro === 'antigos') antigo = Number(b.dataset.id); else atual = Number(b.dataset.id); lista(); tentar(abrir); }
  };
  await Promise.all([buscar(), abrir()]);
}

async function buscar() {
  const minha = ++vez, resto = `&limite=${limite}&q=${encodeURIComponent(busca)}`, r = await api(filtro === 'antigos' ? 'vendas?filtro=servicos' + resto : `tickets?filtro=${filtro}${resto}`);
  if (minha === vez) { dados = r; lista(); }
}
async function abrir() {
  if (filtro === 'antigos') {
    const id = antigo, v = id && await api('vendas/' + id).catch(() => null), el = $('[data-ficha]', raiz);
    if (id !== antigo || filtro !== 'antigos') return;
    if (!v) return pintar(el, h`<div class="vazio">${icone('tickets')}<h2>Ordens de serviço do SMB</h2><p>São os consertos feitos no programa antigo, só para consulta.</p></div>`);
    fichaVenda(el, v, h`<button class="botao" data-de-novo>Novo ticket</button>`);
    $('[data-de-novo]', el).onclick = () => formulario(null, { nome: v.cliente, telefone: v.telefone ? fone(v.telefone) : '', ...(v.situacao === 'aberta' && { modelo: v.aparelho, descricao: [v.problema, v.servico].filter(Boolean).join('\n') }) }, 'modelo');
    return;
  }
  const id = atual, t = id && await api('tickets/' + id).catch(() => null);
  if (id === atual) { aberto = t; ficha(); }
}

function lista() {
  if (filtro === 'antigos') return pintar($('[data-lista]', raiz), dados.lista.length ? h`<div class="grupo">${dados.lista.map(v => itemVenda(v, antigo))}</div>${dados.mais && h`<button class="botao largo" data-mais>Mostrar mais</button>`}` : h`<p class="nota">${busca.trim() ? 'Nada encontrado para esta busca.' : 'As ordens de serviço do SMB aparecem aqui depois da importação.'}</p>`);
  pintar($('[data-lista]', raiz), dados.lista.length
    ? h`<div class="grupo">${dados.lista.map(t => h`<button class="item" data-id="${t.id}" aria-current="${t.id === atual}">
        <span class="meio"><b>${t.modelo}</b><small>${t.nome} · ${numero(t.id)}${esquecido(t) && h` · <span class="atrasado">avisado há ${esquecido(t)} dias</span>`}</small></span>${atrasado(t) ? h`<span class="selo falhou">Atrasado</span>` : selo(t.status)}</button>`)}</div>
      ${dados.mais && h`<button class="botao largo" data-mais>Mostrar mais</button>`}`
    : h`<p class="nota">${busca.trim() ? 'Nada encontrado para esta busca.' : 'Nenhum ticket aqui.'}</p>`);
}

const recarregar = () => tentar(() => raiz?.isConnected ? Promise.all([buscar(), abrir()]) : null);

function ficha() {
  const el = $('[data-ficha]', raiz), t = aberto;
  el.onclick = null;
  if (!t) return pintar(el, h`<div class="vazio">${icone('tickets')}<h2>Escolha um ticket</h2><p>Os dados do cliente e do aparelho aparecem aqui.</p></div>`);
  pintar(el, h`<div class="ficha">
    <header><div><h2>${t.modelo}</h2><p>${numero(t.id)} · Entrou ${quando(t.criado_em)}</p></div>
      <div class="pes"><button class="botao" data-imprimir>Imprimir</button><button class="botao" data-editar>Corrigir</button><button class="botao perigo" data-excluir>Excluir</button></div></header>
    <div class="segmentos" data-situacao>${Object.entries(NOMES).map(([k, n]) => h`<button data-status="${k}" aria-pressed="${k === t.status}">${n}</button>`)}</div>
    ${t.status === 'pronto' && h`<button class="botao verde largo" data-avisar>${t.avisado_em ? 'Avisar de novo no WhatsApp' : 'Avisar cliente no WhatsApp'}</button>`}
    <div class="grupo">
      <button class="item" data-previsao>Previsão<span class="valor ${atrasado(t) && 'atrasado'}">${t.previsao ? quando(t.previsao) : 'Definir'}</span>${icone('seta', 'p seta')}</button>
      <button class="item" data-editar>Valor do serviço<span class="valor">${t.valor == null ? 'Definir' : reais(t.valor)}</span>${icone('seta', 'p seta')}</button>
      <button class="item" data-pagamento>Pagamento<span class="valor">${t.pago_em ? h`<span class="selo pronto">Recebido ${quando(t.pago_em)}</span>` : t.status === 'entregue' && t.valor === 0 ? 'Sem cobrança' : 'Registrar'}</span>${icone('seta', 'p seta')}</button>
      <button class="item" data-triagem><span class="meio quebra"><b>${t.triagem ? 'Triagem feita' : 'Fazer triagem'}</b><small>${resumoTriagem(t.triagem)}</small></span>${icone('seta', 'p seta')}</button>
    </div>
    <p class="rotulo">Peças do estoque</p><div class="grupo" data-pecas></div>
    <p class="rotulo">Fotos e vídeos</p><div data-fotos></div>
    <p class="rotulo">Cliente</p>
    <div class="grupo">
      ${[['Nome', t.nome], ['CPF', t.cpf && cpf(t.cpf)], ['Telefone', fone(t.telefone)]].map(([r, v]) => v ? h`<button class="item" data-copiar="${v}" title="Clique para copiar">${r}<span class="valor">${v}</span></button>` : h`<div class="item">${r}<span class="valor">Não informado</span></div>`)}
      <button class="item" data-mesmo><span class="link">Novo ticket para este cliente</span></button>
      <button class="item" data-entrada>Mensagem de entrada<span class="valor">${t.entrada_em ? 'Enviada ' + quando(t.entrada_em) : 'Enviar'}</span>${icone('seta', 'p seta')}</button>
      <button class="item" data-conversar>Conversa no WhatsApp<span class="valor">${t.naoLidas ? h`<span class="selo pronto">Mensagem nova</span>` : 'Abrir'}</span>${icone('seta', 'p seta')}</button>
      <button class="item" data-contato-wa>Contato no WhatsApp<span class="valor">${t.contato || 'Salvar'}</span>${icone('seta', 'p seta')}</button>
      ${t.junto.map(j => h`<button class="item" data-junto="${j.id}">Veio junto<span class="valor">${j.modelo}, ${numero(j.id)}</span>${icone('seta', 'p seta')}</button>`)}
      ${t.avisado_em && h`<div class="item">Avisado que está pronto<span class="valor">${quando(t.avisado_em)}</span></div>`}
    </div>
    ${t.problemas.length > 0 && h`<p class="rotulo">Problema</p><div class="grupo">${t.problemas.map(p => h`<div class="item">${p}</div>`)}</div>`}
    ${t.descricao && h`<p class="rotulo">Descrição</p><div class="grupo descricao">${t.descricao}</div>`}
  </div>`);
  mostrarPecas($('[data-pecas]', el), t, recarregar);
  const fotos = $('[data-fotos]', el);
  galeria(fotos, t, l => { t.anexos = l; if (!fotos.isConnected) recarregar(); });
  $$('[data-editar]', el).forEach(b => { b.onclick = () => formulario(t, null, b.classList.contains('item') ? 'valor' : 'nome'); });
  $('[data-imprimir]', el).onclick = () => imprimirComprovante(t, numero(t.id));
  $('[data-entrada]', el).onclick = () => confirmarEnvio(t, 'entrada', t.entrada_em ? `Enviar de novo para ${t.nome}?` : `Avisar ${t.nome} da entrada?`);
  $('[data-conversar]', el).onclick = () => abrirConversa(t.telefone);
  $('[data-contato-wa]', el).onclick = () => formContato({ nome: t.contato || t.nome, telefone: t.telefone, editar: !!t.contato }, () => { avisar('Contato salvo no WhatsApp'); recarregar(); });
  $$('[data-junto]', el).forEach(b => { b.onclick = () => abrirTicket(Number(b.dataset.junto)); });
  $('[data-mesmo]', el).onclick = () => formulario(null, { nome: t.nome, cpf: t.cpf, telefone: fone(t.telefone) }, 'modelo');
  $$('[data-copiar]', el).forEach(b => { b.onclick = () => tentar(async () => { await navigator.clipboard.writeText(b.dataset.copiar); avisar('Copiado'); }); });
  $('[data-previsao]', el).onclick = () => mudarPrevisao(t, recarregar);
  $('[data-pagamento]', el).onclick = () => registrarPagamento(t, recarregar);
  $('[data-triagem]', el).onclick = () => fazerTriagem(t, recarregar);
  $('[data-excluir]', el).onclick = async () => {
    const n = t.anexos.length;
    if (!await perguntar({ titulo: 'Excluir este ticket?', texto: `${t.modelo}, de ${t.nome}${n ? `, com ${n === 1 ? '1 arquivo' : n + ' arquivos'} de foto ou vídeo` : ''}. ${t.pago_em ? ` Os ${reais(t.valor)} recebidos saem do Faturamento.` : ''}${!$('[data-pecas] [data-tirar]', el) ? '' : t.status === 'entregue' ? ' As peças continuam fora do estoque, porque foram usadas.' : ' As peças voltam para o estoque.'} Não dá para desfazer.`, sim: 'Excluir', perigo: true })) return;
    await tentar(async () => { pintar(el, ''); await api('tickets/' + t.id, {}, 'DELETE'); atual = null; avisar('Ticket excluído'); });
    recarregar();
  };
  const botao = $('[data-avisar]', el);
  if (botao) botao.onclick = () => avisarPronto(t);
  $('[data-situacao]', el).onclick = async e => {
    const s = e.target.closest('button')?.dataset.status;
    if (!s || s === t.status) return;
    const novo = await tentar(() => api(`tickets/${t.id}/status`, { status: s }));
    if (!novo) return;
    recarregar();
    if (s === 'pronto') return avisarPronto(novo);
    if (s === 'entregue' && novo.valor == null) return registrarPagamento(novo, recarregar);
    const entrou = novo.pago_em && !t.pago_em ? `. ${reais(novo.valor)} no Faturamento` : '';
    avisar(`${t.modelo}: ${NOMES[s]}${entrou}`, false, { texto: 'Desfazer', fn: () => tentar(async () => { await api(`tickets/${t.id}/status`, { status: t.status }); recarregar(); }) });
  };
}

const avisarPronto = t => confirmarEnvio(t, 'pronto', `Avisar ${t.nome}?`);
async function confirmarEnvio(t, tipo, titulo) {
  await tentar(async () => {
    const destinos = [{ ticketId: t.id }];
    const [p] = await api('previa', { tipo, destinos });
    if (!await perguntar({ titulo, texto: `“${p.texto}”`, sim: 'Enviar', nao: 'Agora não' })) return;
    await api('enviar', { tipo, destinos });
    avisar('Aviso a caminho do WhatsApp');
  });
}

/** Chamado quando a fila de envios anda: só redesenha se este ticket mudou, para não interromper uma foto subindo. */
export async function recarregarTickets() {
  if (!raiz?.isConnected || !aberto) return;
  const t = await api('tickets/' + aberto.id).catch(() => null);
  if (t && aberto?.id === t.id && (t.avisado_em !== aberto.avisado_em || t.entrada_em !== aberto.entrada_em || t.contato !== aberto.contato || t.naoLidas !== aberto.naoLidas)) { aberto = t; ficha(); }
}

/** Os campos de um aparelho. Cada um tem os próprios problemas, valor e previsão. */
function blocoAparelho(area, v, foco, aoMudar) {
  const el = document.createElement('div'), marcados = v.problemas ?? [], extras = marcados.filter(p => !PROBLEMAS.includes(p));
  const auto = c => c === foco && 'autofocus';
  pintar(el, h`<h3 class="numero-aparelho"></h3>
    <p class="rotulo">Aparelho</p>
    <div class="grupo"><label class="item">Modelo<input name="modelo" value="${v.modelo}" placeholder="Ex.: iPhone 13, Galaxy A54" autocomplete="off" maxlength="120" ${auto('modelo')}></label></div>
    <div data-propria><p class="rotulo">Previsão de entrega</p><div data-previsao-campo></div></div>
    <p class="rotulo">Problema</p>
    <div class="grupo problemas">${[...PROBLEMAS, ...extras].map(p => h`<label class="item"><input class="marca" type="checkbox" name="problemas" value="${p}" ${marcados.includes(p) && 'checked'}>${p}</label>`)}</div>
    <div data-orcamento></div>
    <p class="rotulo">Descrição (opcional)</p>
    <div class="grupo"><textarea class="texto" name="descricao" maxlength="2000" placeholder="Detalhes, senha do aparelho">${v.descricao}</textarea></div>`);
  area.append(el);
  const modelo = () => $('[name=modelo]', el).value.trim(), problemas = () => $$('[name=problemas]:checked', el).map(p => p.value);
  const orcamento = campoOrcamento($('[data-orcamento]', el), { v, foco: foco === 'valor', modelo, problemas, aoMudar });
  el.addEventListener('input', () => orcamento.atualizar());
  return { el, orcamento };
}

export function formulario(t, inicial = {}, foco = 'nome') {
  const v = t ?? inicial ?? {}, iniciais = v.aparelhos ?? [v];
  let quantos = iniciais.length;
  const d = folha(h`<form novalidate>
    <div class="barra"><button type="button" class="link" data-fechar>Cancelar</button><h2>${t ? 'Corrigir ' + numero(t.id) : 'Novo ticket'}</h2><button class="link forte">Salvar</button></div>
    <div class="conteudo">
      <p class="erro" role="alert"></p>
      <p class="rotulo">Cliente</p>
      <div class="grupo">
        <label class="item">Nome<input name="nome" value="${v.nome}" placeholder="Nome completo" autocomplete="off" maxlength="120" ${foco === 'nome' && 'autofocus'}></label>
        <label class="item">CPF<input name="cpf" value="${v.cpf && cpf(v.cpf)}" placeholder="Opcional" inputmode="numeric" autocomplete="off"></label>
        <label class="item">Telefone<input name="telefone" value="${t ? fone(t.telefone) : v.telefone}" placeholder="(00) 00000-0000" inputmode="tel" autocomplete="off"></label>
        ${!t && h`<div class="item">Quantos aparelhos?<div class="contador direita" data-quantos><button type="button" data-n="-1" aria-label="Menos um">${icone('menos', 'p')}</button><input name="quantos" value="${quantos}" inputmode="numeric" maxlength="2" autocomplete="off" aria-label="Quantidade de aparelhos"><button type="button" data-n="1" aria-label="Mais um">${icone('mais', 'p')}</button></div></div>`}
      </div>
      <div data-comum hidden>
        <div class="grupo"><label class="item"><input class="marca" type="checkbox" name="mesma" ${v.mesmaPrevisao !== false && 'checked'}><span class="meio quebra"><b>A mesma previsão para todos</b><small>Desmarque para escolher uma para cada aparelho</small></span></label></div>
        <div data-comum-campo><p class="rotulo">Previsão de todos</p><div data-previsao-campo></div></div>
        <div class="fichas pular" data-pular></div>
      </div>
      <div data-aparelhos></div>
      ${!t && h`<p class="rotulo">Mensagem de entrada</p>
        <div class="grupo"><label class="item"><input class="marca" type="checkbox" name="avisar" ${v.avisar !== false && 'checked'}><span class="meio quebra"><b>Avisar o cliente no WhatsApp ao salvar</b><small data-sem-wa hidden>O WhatsApp está desconectado: o ticket é salvo, mas a mensagem não sai.</small></span></label></div>
        <div class="conversa" data-previa></div>`}
    </div></form>`);
  const f = $('form', d), area = $('[data-aparelhos]', d), blocos = [];
  let espera, vezPrevia = 0;

  function criarBloco(x) {
    const i = blocos.length, { el, orcamento } = blocoAparelho(area, x, foco, () => { $('.erro', d).textContent = ''; });
    const b = { el, campo: n => $(`[name=${n}]`, el) };
    b.previsao = campoPrazo($('[data-previsao-campo]', el), { rotulo: 'Dia e hora', valor: x.previsao ?? null, opcional: true, aoMudar: () => pedirPrevia() });
    b.ler = () => ({ modelo: b.campo('modelo').value, ...orcamento.ler(), descricao: b.campo('descricao').value, problemas: $$('[name=problemas]:checked', el).map(p => p.value), previsao: b.previsao.valor });
    sugerirTexto(b.campo('modelo'), 'modelo', () => { orcamento.atualizar(); pedirPrevia(); });
    blocos[i] = b;
  }
  const ativos = () => blocos.slice(0, quantos);
  const MAX = 10, junta = $('[data-comum]', d);
  let comum = null, unida = false, entrou = null; // unida: vale a previsão de todos; entrou: a que havia quando passou a valer
  const nomesPular = () => { if (junta) pintar($('[data-pular]', junta), quantos > 2 && ativos().map((b, i) => h`<button type="button" data-ir="${i}">${i + 1}${b.campo('modelo').value.trim() && ' · ' + b.campo('modelo').value.trim()}</button>`)); };
  /** Trocar entre "a mesma para todos" e "uma para cada" leva junto o que já estava escolhido. */
  function acertarPrevisao() {
    if (t) return;
    const quer = quantos > 1 && f.mesma.checked;
    if (quer && !unida) { entrou = blocos[0].previsao.valor; comum.definir(entrou); }
    if (!quer && unida) for (const b of blocos) if (comum.valor !== entrou || b.previsao.valor == null) b.previsao.definir(comum.valor);
    unida = quer;
    junta.hidden = quantos < 2;
    $('[data-comum-campo]', junta).hidden = !unida;
    blocos.forEach(b => { $('[data-propria]', b.el).hidden = unida; });
    nomesPular();
  }
  /** Diminuir só esconde: se foi sem querer, o que estava preenchido continua lá. */
  function mostrarBlocos() {
    while (blocos.length < quantos) criarBloco(iniciais[blocos.length] ?? { previsao: unida ? comum.valor : blocos[0]?.previsao.valor });
    blocos.forEach((b, i) => { b.el.hidden = i >= quantos; $('.numero-aparelho', b.el).textContent = quantos > 1 ? `Aparelho ${i + 1} de ${quantos}` : ''; });
    acertarPrevisao();
  }
  const contato = () => ({ nome: f.nome.value, cpf: f.cpf.value, telefone: f.telefone.value });
  const ler = () => t ? { ...contato(), ...blocos[0].ler() } : { ...contato(), aparelhos: ativos().map(b => ({ ...b.ler(), ...(unida && { previsao: comum.valor }) })), mesmaPrevisao: f.mesma.checked, avisar: f.avisar.checked, agendamentoId: v.agendamentoId };

  function pedirPrevia() {
    if (t) return;
    clearTimeout(espera);
    espera = setTimeout(async () => {
      const minha = ++vezPrevia, el = $('[data-previa]', d);
      if (!f.avisar.checked) return pintar(el, '');
      const p = await api('previa/entrada', ler()).catch(() => null);
      if (!p || minha !== vezPrevia) return;
      $('[data-sem-wa]', d).hidden = p.conectado;
      pintar(el, h`<span class="para">${p.nome || 'Sem nome salvo no WhatsApp'}</span><div class="balao">${p.texto}</div>`);
    }, 250);
  }

  if (!t) {
    comum = campoPrazo($('[data-previsao-campo]', junta), { rotulo: 'Dia e hora', valor: null, opcional: true, aoMudar: () => pedirPrevia() });
    f.mesma.onchange = acertarPrevisao;
    $('[data-pular]', junta).onclick = e => { const b = e.target.closest('[data-ir]'); if (b) mostrarAparelho(Number(b.dataset.ir)); };
  }
  const mostrarAparelho = i => { blocos[i].el.scrollIntoView(); blocos[i].campo('modelo').focus({ preventScroll: true }); };
  mostrarBlocos();
  mascarar(f.cpf, 'cpf');
  mascarar(f.telefone, 'fone');
  const usarCliente = c => { f.nome.value = c.nome; f.telefone.value = fone(c.telefone); if (c.cpf) f.cpf.value = cpf(c.cpf); blocos[0].campo('modelo').focus(); pedirPrevia(); };
  if (!t) for (const c of [f.nome, f.cpf, f.telefone]) sugerirCliente(c, usarCliente);
  const seg = $('[data-quantos]', d);
  const mudarQuantos = n => {
    quantos = Math.min(MAX, Math.max(1, n || 1));
    const [menos, mais] = $$('button', seg);
    menos.disabled = quantos === 1; mais.disabled = quantos === MAX;
    mostrarBlocos();
    pedirPrevia();
  };
  if (seg) {
    seg.onclick = e => { const b = e.target.closest('button'); if (b) { mudarQuantos(quantos + Number(b.dataset.n)); f.quantos.value = quantos; } };
    f.quantos.onfocus = () => f.quantos.select();
    f.quantos.oninput = () => { const n = Number(f.quantos.value.replace(/\D/g, '')); if (n) mudarQuantos(n); };
    f.quantos.onblur = () => { f.quantos.value = quantos; };
    f.quantos.onkeydown = e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); mudarQuantos(quantos + (e.key === 'ArrowUp' ? 1 : -1)); f.quantos.value = quantos; } };
    mudarQuantos(quantos);
  }
  f.oninput = () => { $('.erro', d).textContent = ''; nomesPular(); pedirPrevia(); };
  const rasc = !t && rascunho(d, 'ticket', 'Este ticket', ler, r => formulario(null, r), v.recuperado);
  d.addEventListener('close', () => clearTimeout(espera));
  pedirPrevia();

  f.onsubmit = async e => {
    e.preventDefault();
    const salvar = $('.forte', d);
    if (salvar.disabled) return;
    salvar.disabled = true;
    try {
      if (unida && comum.invalido) throw new Error('Não entendi a previsão de todos. Exemplo: 30/12 18h');
      const ruim = unida ? -1 : ativos().findIndex(b => b.previsao.invalido);
      if (ruim >= 0) throw new Error(`${quantos > 1 ? `Aparelho ${ruim + 1}: não` : 'Não'} entendi a previsão. Exemplo: 30/12 18h`);
      const mandar = mais => api(t ? 'tickets/' + t.id : 'tickets', { ...ler(), ...mais }, t ? 'PUT' : 'POST');
      const novo = await mandar().catch(async e => {
        if (e.status !== 409) throw e;
        // Falta no estoque: quem está no balcão decide se a peça existe de verdade.
        if (!await perguntar({ titulo: 'Usar mesmo assim?', texto: `${e.message}. A quantidade vai ficar negativa até alguém contar.`, sim: 'Usar' })) return null;
        return mandar({ semEstoque: true });
      });
      if (!novo) { salvar.disabled = false; return; }
      if (rasc) rasc.salvo();
      d.close();
      if (t) { avisar('Ticket atualizado'); return recarregar(); }
      const criados = novo.ids.length > 2 ? `${novo.ids.length} tickets criados` : novo.ids.length > 1 ? `Tickets ${novo.ids.map(numero).join(' e ')} criados` : `Ticket ${numero(novo.id)} criado`;
      avisar(criados + (novo.aviso === 'enviando' ? '. Mensagem a caminho do WhatsApp' : novo.aviso ? '. A mensagem não saiu: conecte o WhatsApp e envie pela ficha' : ''), novo.aviso === 'nao-saiu');
      abrirTicket(novo.id);
    } catch (erro) {
      const qual = /^Aparelho (\d+): /.exec(erro.message);
      if (qual) { mostrarAparelho(qual[1] - 1); avisar(erro.message, true); }
      else { $('.erro', d).textContent = erro.message; $('.conteudo', d).scrollTop = 0; }
      salvar.disabled = false;
    }
  };
}
