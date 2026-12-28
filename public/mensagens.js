import { reduzir } from './imagem.js';
import { campoPrazo } from './prazo.js';
import { $, api, avisar, digitos, folha, fone, h, icone, mascarar, perguntar, pintar, plural, quando, semAcento, tentar } from './util.js';

const SITUACAO = { fila: 'Na fila', enviando: 'Enviando', enviado: 'Enviado', entregue: 'Entregue', lido: 'Lido', falhou: 'Falhou', cancelado: 'Cancelado' };
const COR = { enviando: 'conserto', enviado: 'conserto', entregue: 'pronto', lido: 'pronto', falhou: 'falhou' };

export const avisoWa = wa => wa.situacao !== 'conectado' && h`<div class="grupo"><button class="item" data-ajustes>
  <span class="meio"><b>WhatsApp desconectado</b><small>Conecte para poder enviar mensagens</small></span>${icone('seta', 'p seta')}</button></div>`;

const baloes = (lista, imagem) => h`<div class="conversa">${lista.slice(0, 6).map(p => h`
  <span class="para">${p.nome || fone(p.telefone)}${p.nome ? '' : ' · sem nome salvo no WhatsApp'}</span>
  <div class="balao">${imagem && h`<img src="${imagem}" alt="">`}${p.texto}</div>`)}
  ${lista.length > 6 && h`<span class="para">e mais ${lista.length - 6}</span>`}</div>`;

/* ---------- Avisos ---------- */
let aba = 'pronto', avulsos = [], marcados = new Set(), previsao = null, elAvisos = null, pedido = 0;

export async function telaAvisos(el, wa) {
  elAvisos = el;
  pintar(el, h`<div class="pagina">
    <div class="topo"><h1>Avisos</h1><div class="segmentos" data-abas>${[['pronto', 'Está pronto'], ['previsao', 'Nova previsão'], ['historico', 'Histórico']]
      .map(([k, n]) => h`<button data-aba="${k}" aria-pressed="${aba === k}">${n}</button>`)}</div></div>
    <div data-corpo class="coluna rola"></div></div>`);
  $('[data-abas]', el).onclick = e => { const b = e.target.closest('button'); if (b && b.dataset.aba !== aba) { aba = b.dataset.aba; marcados.clear(); previsao = null; tentar(() => telaAvisos(el, wa)); } };
  const corpo = $('[data-corpo]', el), minha = aba;
  if (aba === 'historico') { corpo.dataset.historico = ''; return historico(); }

  const { lista } = await api(`tickets?limite=300&filtro=${aba === 'pronto' ? 'pronto' : 'conserto-aberto'}`);
  if (aba !== minha || !corpo.isConnected && $('[data-corpo]', el) !== corpo) return;
  marcados = new Set([...marcados].filter(id => lista.some(t => t.id === id)));
  corpo.className = 'duas';
  const linhas = detalhe => lista.length ? h`<div class="grupo">${lista.map(t => h`<label class="item"><input class="marca" type="checkbox" data-ticket="${t.id}" ${marcados.has(t.id) && 'checked'}>
    <span class="meio"><b>${t.modelo}</b><small>${t.nome}${detalhe(t)}</small></span></label>`)}</div>` : null;
  pintar(corpo, h`<div class="coluna"><div class="rola"><div data-wa>${avisoWa(wa)}</div>
      ${aba === 'pronto' ? h`<p class="rotulo">Prontos para retirar</p>
        ${linhas(t => t.avisado_em ? ` · avisado ${quando(t.avisado_em)}` : '') ?? h`<div class="grupo"><div class="item"><small>Quando um ticket for marcado como Pronto, ele aparece aqui.</small></div></div>`}
        <p class="rotulo">Outros números</p>
        <div class="grupo" data-avulsos></div>
        <form class="grupo adicionar">
          <label class="item">Telefone<input name="telefone" placeholder="(00) 00000-0000" inputmode="tel" autocomplete="off"></label>
          <label class="item">O que ficou pronto<input name="aparelho" placeholder="aparelho" maxlength="120" autocomplete="off"></label>
          <div class="item"><button class="link">Adicionar</button><button type="button" class="link" data-agenda>Buscar na agenda</button></div>
        </form>` : h`<p class="rotulo">Nova previsão</p><div data-prazo-campo></div>
        <p class="rotulo">Aparelhos em aberto</p>
        ${linhas(t => t.previsao ? ` · previsto ${quando(t.previsao)}` : ' · sem previsão') ?? h`<div class="grupo"><div class="item"><small>Nenhum aparelho na fila ou em conserto.</small></div></div>`}`}</div></div>
    <div class="coluna"><div class="rola" data-previa></div><div class="rodape"><button class="botao verde largo" data-enviar></button></div></div>`);

  corpo.onchange = e => {
    const id = Number(e.target.dataset.ticket);
    if (!id) return;
    e.target.checked ? marcados.add(id) : marcados.delete(id);
    previa();
  };
  $('[data-enviar]', corpo).onclick = async e => {
    e.target.disabled = true;
    const r = await tentar(() => api('enviar', { tipo: aba, destinos: destinos() }));
    if (!r) { e.target.disabled = false; return; }
    marcados.clear(); avulsos = []; previsao = null;
    avisar(`${plural(r.total, 'aviso', 'avisos')} a caminho do WhatsApp`);
    aba = 'historico';
    telaAvisos(el, wa);
  };
  if (aba === 'previsao') {
    let espera;
    campoPrazo($('[data-prazo-campo]', corpo), { rotulo: 'Dia e hora', valor: previsao, aoMudar: v => { previsao = v; clearTimeout(espera); espera = setTimeout(previa, 150); } });
    return previa();
  }
  const f = $('form', corpo);
  mascarar(f.telefone, 'fone');
  f.onsubmit = e => {
    e.preventDefault();
    tentar(async () => {
      const novo = { telefone: f.telefone.value, aparelho: f.aparelho.value };
      const [p] = await api('previa', { tipo: 'pronto', destinos: [novo] });
      avulsos.push({ ...novo, telefone: '+' + p.telefone, nome: p.nome });
      f.reset(); f.telefone.focus(); mostrarAvulsos(); previa();
    });
  };
  $('[data-agenda]', corpo).onclick = () => agenda(c => { f.telefone.value = fone(c.telefone); f.aparelho.focus(); });
  $('[data-avulsos]', corpo).onclick = e => {
    const b = e.target.closest('[data-tirar]');
    if (b) { avulsos.splice(Number(b.dataset.tirar), 1); mostrarAvulsos(); previa(); }
  };
  mostrarAvulsos();
  previa();
}

const destinos = () => aba === 'previsao' ? [...marcados].map(ticketId => ({ ticketId, previsao }))
  : [...[...marcados].map(ticketId => ({ ticketId })), ...avulsos];

function mostrarAvulsos() {
  const el = $('[data-avulsos]', elAvisos);
  el.hidden = !avulsos.length;
  pintar(el, avulsos.map((a, i) => h`<div class="item"><span class="meio"><b>${a.nome || fone(a.telefone)}</b><small>${a.aparelho || 'aparelho'}</small></span>
    <button class="link" data-tirar="${i}" aria-label="Remover">${icone('x', 'p')}</button></div>`));
}

async function previa() {
  const el = $('[data-previa]', elAvisos), botao = $('[data-enviar]', elAvisos), d = destinos(), vez = ++pedido, falta = aba === 'previsao' && !previsao;
  botao.disabled = !d.length || falta;
  botao.textContent = d.length > 1 ? `Enviar ${d.length} avisos` : 'Enviar aviso';
  if (d.length && falta) return pintar(el, h`<div class="vazio">${icone('agenda')}<h2>Para quando fica?</h2><p>Escolha a nova previsão ao lado. Ela também é salva nos tickets.</p></div>`);
  if (!d.length) return pintar(el, h`<div class="vazio">${icone('avisos')}<h2>Quem vai receber?</h2><p>${aba === 'pronto' ? 'Marque um aparelho pronto ou adicione um número.' : 'Marque os aparelhos que mudaram de prazo.'} A mensagem aparece aqui antes de sair.</p></div>`);
  const lista = await tentar(() => api('previa', { tipo: aba, destinos: d }));
  if (!lista || vez !== pedido) return;
  // Aparelhos do mesmo cliente para o mesmo dia saem numa mensagem só.
  botao.textContent = lista.length > 1 ? `Enviar ${lista.length} avisos` : 'Enviar aviso';
  pintar(el, baloes(lista));
}

export async function historico() {
  const el = $('[data-historico]');
  if (!el) return;
  const { pendentes, lista } = await api('envios');
  if (!el.isConnected) return;
  if (!lista.length) return pintar(el, h`<div class="vazio">${icone('avisos')}<h2>Nenhuma mensagem ainda</h2><p>Os avisos e as promoções enviados aparecem aqui.</p></div>`);
  pintar(el, h`${pendentes > 0 && h`<div class="grupo"><div class="item"><span class="meio"><b>${plural(pendentes, 'mensagem saindo', 'mensagens saindo')}</b><small>Deixe o app aberto até terminar</small></span><button class="link perigo" data-parar>Parar envio</button></div></div>`}
    <div class="grupo">${lista.map(e => h`<div class="item"><span class="meio"><b>${e.nome || e.cliente || fone(e.telefone)}</b>
      <small title="${e.texto}">${e.erro || e.texto}</small></span>
      <small>${quando(e.enviado_em ?? e.criado_em)}</small><span class="selo ${COR[e.status]}">${SITUACAO[e.status]}</span>
      ${['falhou', 'cancelado'].includes(e.status) && h`<button class="link" data-repetir="${e.id}">Reenviar</button>`}</div>`)}</div>`);
  el.onclick = ev => {
    if (ev.target.closest('[data-parar]')) tentar(() => api('envios/cancelar', {}));
    const r = ev.target.closest('[data-repetir]');
    if (r) tentar(() => api(`envios/${r.dataset.repetir}/repetir`, {}));
  };
}

/** Busca nos contatos salvos no WhatsApp conectado. */
export function agenda(escolher) {
  const d = folha(h`<div class="miolo"><div class="barra"><button class="link" data-fechar>Cancelar</button><h2>Agenda do WhatsApp</h2><span></span></div>
    <div class="conteudo"><label class="busca">${icone('busca', 'p')}<input type="search" placeholder="Nome ou número" autofocus></label><div data-achados></div></div></div>`);
  let achados = [], vez = 0;
  const buscar = async q => {
    const minha = ++vez, r = await tentar(() => api('contatos?q=' + encodeURIComponent(q)));
    if (!r || minha !== vez) return;
    achados = r;
    pintar($('[data-achados]', d), r.length ? h`<div class="grupo">${r.map((c, i) => h`<button class="item" data-i="${i}"><span class="meio"><b>${c.nome}</b><small>${fone(c.telefone)}</small></span></button>`)}</div>`
      : h`<p class="nota">Nenhum contato encontrado. Os nomes chegam depois que o WhatsApp é conectado.</p>`);
  };
  $('input', d).oninput = e => buscar(e.target.value);
  $('[data-achados]', d).onclick = e => { const b = e.target.closest('[data-i]'); if (b) { d.close(); escolher(achados[b.dataset.i]); } };
  buscar('');
}

/* ---------- Promoções ---------- */
let promos = [], promoAtual = null, elPromos = null;

export async function telaPromocoes(el, wa) {
  elPromos = el;
  promos = await api('promocoes');
  if (!promos.some(p => p.id === promoAtual)) promoAtual = promos[0]?.id ?? null;
  pintar(el, h`<div class="pagina">
    <div class="topo"><h1>Promoções</h1><button class="botao azul" data-nova>${icone('mais', 'p')}Nova promoção</button></div>
    <div class="duas"><div class="coluna"><div class="rola"><div data-wa>${avisoWa(wa)}</div><div data-lista></div></div></div>
    <div class="coluna"><div class="rola" data-promo></div></div></div></div>`);
  $('[data-nova]', el).onclick = () => formPromo();
  $('[data-lista]', el).onclick = e => { const b = e.target.closest('[data-id]'); if (b) { promoAtual = Number(b.dataset.id); mostrarPromos(); } };
  mostrarPromos();
}

async function mostrarPromos() {
  pintar($('[data-lista]', elPromos), promos.length > 0 && h`<div class="grupo">${promos.map(p => h`<button class="item" data-id="${p.id}" aria-current="${p.id === promoAtual}">
    <span class="meio"><b>${p.titulo}</b><small>${p.texto}</small></span></button>`)}</div>`);
  const el = $('[data-promo]', elPromos), p = promos.find(x => x.id === promoAtual);
  if (!p) return pintar(el, h`<div class="vazio">${icone('promocoes')}<h2>Nenhuma promoção criada</h2><p>Escreva uma vez, guarde aqui e envie para quantos clientes quiser.</p></div>`);
  pintar(el, h`<div class="promo"><h2>${p.titulo}</h2>
    <div class="conversa"><div class="balao">${p.tem_imagem > 0 && h`<img src="/api/promocoes/${p.id}/imagem?v=${Date.now()}" alt="Imagem da promoção">`}${p.texto}</div></div>
    <button class="botao verde largo" data-enviar>Escolher clientes e enviar</button>
    <div class="pes rodape"><button class="botao" data-editar>Editar</button><button class="botao perigo" data-excluir>Excluir</button></div></div>`);
  $('[data-enviar]', el).onclick = () => enviarPromo(p);
  $('[data-editar]', el).onclick = () => formPromo(p);
  $('[data-excluir]', el).onclick = async () => {
    if (!await perguntar({ titulo: 'Excluir esta promoção?', texto: p.titulo, sim: 'Excluir', perigo: true })) return;
    await tentar(async () => { await api('promocoes/' + p.id, {}, 'DELETE'); promos = promos.filter(x => x !== p); promoAtual = promos[0]?.id; mostrarPromos(); });
  };
}

function formPromo(p) {
  let foto; // undefined = não mexeu; null = removeu
  const d = folha(h`<form novalidate>
    <div class="barra"><button type="button" class="link" data-fechar>Cancelar</button><h2>${p ? 'Editar promoção' : 'Nova promoção'}</h2><button class="link forte">Salvar</button></div>
    <div class="conteudo"><p class="erro" role="alert"></p>
      <div class="grupo"><label class="item">Título<input name="titulo" value="${p?.titulo}" placeholder="Só você vê" maxlength="80" autocomplete="off" autofocus></label></div>
      <p class="rotulo">Mensagem</p>
      <div class="grupo"><textarea class="texto" name="texto" rows="7" maxlength="1500" placeholder="Oi, {nome}! Esta semana a troca de película sai com desconto.">${p?.texto}</textarea></div>
      <p class="nota nota-apos">{nome} vira o nome salvo no WhatsApp. Quem não tem nome salvo recebe a mensagem sem ele.</p>
      <p class="rotulo">Imagem (opcional)</p>
      <div class="grupo"><img class="previa-imagem" alt="" hidden><div class="item"><button type="button" class="link" data-escolher>Escolher imagem</button><button type="button" class="link perigo" data-remover hidden>Remover</button></div></div>
      <input type="file" accept="image/*" hidden>
    </div></form>`);
  const f = $('form', d), img = $('.previa-imagem', d), arq = $('input[type=file]', d);
  const ver = src => { img.hidden = $('[data-remover]', d).hidden = !src; if (src) img.src = src; };
  if (p?.tem_imagem) ver(`/api/promocoes/${p.id}/imagem?v=${Date.now()}`);
  $('[data-escolher]', d).onclick = () => arq.click();
  $('[data-remover]', d).onclick = () => { foto = null; arq.value = ''; ver(null); };
  arq.onchange = () => arq.files[0] && tentar(async () => { foto = await reduzir(arq.files[0]); ver('data:image/jpeg;base64,' + foto.imagem); });
  f.onsubmit = async e => {
    e.preventDefault();
    try {
      const corpo = { titulo: f.titulo.value, texto: f.texto.value, ...(foto === null ? { imagem: null } : foto) };
      const nova = await api(p ? 'promocoes/' + p.id : 'promocoes', corpo, p ? 'PUT' : 'POST');
      d.close();
      promos = p ? promos.map(x => x.id === p.id ? nova : x) : [nova, ...promos];
      promoAtual = nova.id;
      mostrarPromos();
    } catch (erro) { $('.erro', d).textContent = erro.message; $('.conteudo', d).scrollTop = 0; }
  };
}

async function enviarPromo(p) {
  const clientes = await tentar(() => api('clientes'));
  if (!clientes) return;
  const lista = clientes.map(c => ({ ...c, marcado: false }));
  const d = folha(h`<div class="miolo"><div class="barra"><button class="link" data-fechar>Cancelar</button><h2>${p.titulo}</h2><button class="link" data-todos>Marcar todos</button></div>
    <div class="conteudo">
      <form class="grupo"><label class="item">Outro número<input name="telefone" placeholder="(00) 00000-0000" inputmode="tel" autocomplete="off"></label>
        <div class="item"><button class="link">Adicionar</button><button type="button" class="link" data-agenda>Buscar na agenda</button></div></form>
      <p class="rotulo">Clientes</p>
      <label class="busca">${icone('busca', 'p')}<input type="search" placeholder="Buscar cliente"></label>
      <div data-clientes></div>
    </div><div class="pe"><button class="botao verde largo" data-enviar></button></div></div>`);
  const busca = $('input[type=search]', d), f = $('form', d);
  mascarar(f.telefone, 'fone');
  const visiveis = () => {
    const q = semAcento(busca.value), n = digitos(busca.value);
    return lista.filter(c => semAcento(c.nome || '').includes(q) || (n && c.telefone.includes(n)));
  };
  const mostrar = () => {
    const v = visiveis(), n = lista.filter(c => c.marcado).length, livres = v.filter(c => !c.recusou);
    pintar($('[data-clientes]', d), v.length ? h`<div class="grupo">${v.map(c => h`<label class="item"><input class="marca" type="checkbox" data-i="${lista.indexOf(c)}" ${c.marcado && 'checked'} ${c.recusou && 'disabled'}>
      <span class="meio"><b>${c.nome || fone(c.telefone)}</b><small>${fone(c.telefone)}${c.recusou ? ' · não quer promoções' : ''}</small></span>
      <button type="button" class="link" data-recusa="${lista.indexOf(c)}">${c.recusou ? 'Liberar' : 'Não enviar'}</button></label>`)}</div>`
      : h`<p class="nota">${lista.length ? 'Nenhum cliente encontrado.' : 'Os clientes dos tickets aparecem aqui.'}</p>`);
    $('[data-todos]', d).textContent = livres.length && livres.every(c => c.marcado) ? 'Desmarcar' : 'Marcar todos';
    const b = $('[data-enviar]', d);
    b.disabled = !n;
    b.textContent = n ? `Enviar para ${plural(n, 'cliente', 'clientes')}` : 'Escolha os clientes';
  };
  const adicionar = c => {
    const ja = lista.find(x => x.telefone === c.telefone);
    if (ja) ja.marcado = !ja.recusou; else lista.unshift({ ...c, marcado: !c.recusou });
    mostrar();
  };
  busca.oninput = mostrar;
  f.onsubmit = e => {
    e.preventDefault();
    tentar(async () => {
      const [c] = await api('previa', { tipo: 'promo', promocaoId: p.id, destinos: [{ telefone: f.telefone.value }] });
      f.reset(); adicionar({ telefone: c.telefone, nome: c.nome, recusou: c.recusou });
    });
  };
  $('[data-agenda]', d).onclick = () => agenda(adicionar);
  $('[data-todos]', d).onclick = () => {
    const livres = visiveis().filter(c => !c.recusou), marcar = !livres.every(c => c.marcado);
    livres.forEach(c => { c.marcado = marcar; });
    mostrar();
  };
  $('[data-clientes]', d).onchange = e => { lista[e.target.dataset.i].marcado = e.target.checked; mostrar(); };
  $('[data-clientes]', d).onclick = e => {
    const b = e.target.closest('[data-recusa]');
    if (!b) return;
    e.preventDefault();
    const c = lista[b.dataset.recusa];
    tentar(async () => {
      await api('recusas', { telefone: '+' + c.telefone, recusou: !c.recusou });
      c.recusou = !c.recusou; c.marcado = false; mostrar();
    });
  };
  $('[data-enviar]', d).onclick = () => tentar(async () => {
    const corpo = { tipo: 'promo', promocaoId: p.id, destinos: lista.filter(c => c.marcado).map(c => ({ telefone: '+' + c.telefone })) };
    const previas = await api('previa', corpo), n = previas.length;
    const c = folha(h`<div class="miolo"><div class="barra"><button class="link" data-fechar>Voltar</button><h2>Conferir e enviar</h2><span></span></div>
      <div class="conteudo">${baloes(previas, p.tem_imagem ? `/api/promocoes/${p.id}/imagem` : null)}
      ${n > 30 && h`<p class="nota">São muitos envios de uma vez. O WhatsApp pode restringir o número da loja se as pessoas marcarem como spam. Prefira enviar em partes, para quem já é cliente.</p>`}</div>
      <div class="pe"><button class="botao verde largo" data-confirmar>Enviar para ${plural(n, 'cliente', 'clientes')}</button></div></div>`);
    $('[data-confirmar]', c).onclick = async e => {
      e.target.disabled = true;
      const r = await tentar(() => api('enviar', corpo));
      if (!r) { e.target.disabled = false; return; }
      c.close(); d.close();
      avisar(`Promoção saindo para ${plural(r.total, 'cliente', 'clientes')}`);
      aba = 'historico';
      dispatchEvent(new CustomEvent('ir', { detail: 'avisos' }));
    };
  });
  mostrar();
}
