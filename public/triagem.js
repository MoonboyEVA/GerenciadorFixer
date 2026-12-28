import { $, api, avisar, folha, h, pintar, quando } from './util.js';
import { galeria } from './anexos.js';

const TESTES = ['Liga', 'Tela e toque', 'Câmeras', 'Alto-falante', 'Microfone', 'Botões', 'Carregamento', 'Wi-Fi e sinal', 'Biometria', 'Vibração'];
const MARCAS = ['Tela trincada', 'Riscos', 'Amassado', 'Tampa quebrada', 'Sinal de líquido', 'Já foi aberto'];
const ACESSORIOS = ['Capinha', 'Chip', 'Cartão de memória', 'Carregador', 'Cabo', 'Caixa'];

/** Resumo curto para a ficha do ticket. */
export function resumoTriagem(t) {
  if (!t) return 'Registre como o aparelho chegou';
  const ruins = Object.keys(t.testes).filter(k => t.testes[k] === 'defeito'), sem = TESTES.filter(k => !t.testes[k]).length;
  const p = [ruins.length ? 'Defeito: ' + ruins.join(', ') : sem === TESTES.length ? '' : 'Sem defeito nos testes', t.marcas.join(', '),
    t.acessorios.length ? 'Deixou: ' + t.acessorios.join(', ') : ''].filter(Boolean);
  return p.join(' · ') || 'Nada marcado';
}

export function fazerTriagem(ticket, aoSalvar) {
  const antes = ticket.triagem, testes = { ...antes?.testes };
  const caixas = (nome, lista) => h`<div class="grupo problemas">${lista.map(x => h`<label class="item"><input class="marca" type="checkbox" name="${nome}" value="${x}" ${antes?.[nome].includes(x) && 'checked'}>${x}</label>`)}</div>`;
  const d = folha(h`<form novalidate>
    <div class="barra"><button type="button" class="link" data-fechar>Cancelar</button><h2>Triagem · ${ticket.modelo}</h2><button class="link forte">Salvar</button></div>
    <div class="conteudo">
      <p class="rotulo">Fotos e vídeos</p><div data-fotos></div><p class="nota nota-foto">Arraste para cá, cole com Ctrl+V ou clique em Adicionar. São salvos na hora.</p>
      <div class="rotulo com-acao">Testes<button type="button" class="link" data-tudo>Tudo funcionando</button></div>
      <div class="grupo" data-testes></div>
      <p class="rotulo">Marcas no aparelho</p>${caixas('marcas', MARCAS)}
      <p class="rotulo">Deixou junto</p>${caixas('acessorios', ACESSORIOS)}
      <p class="rotulo">Observação (opcional)</p>
      <div class="grupo"><textarea class="texto" name="observacao" maxlength="1000">${antes?.observacao}</textarea></div>
      ${antes && h`<p class="nota nota-apos">Feita ${quando(antes.feita_em)}${antes.alterada_em - antes.feita_em > 60000 ? `, alterada ${quando(antes.alterada_em)}` : ''}</p>`}
    </div></form>`);
  const f = $('form', d);
  const desenhar = () => pintar($('[data-testes]', d), TESTES.map(k => h`<div class="item"><span class="meio">${k}</span><div class="segmentos curto" data-teste="${k}">
    ${[['ok', 'OK'], ['defeito', 'Defeito'], ['', 'Não testado']].map(([v, n]) => h`<button type="button" data-v="${v}" aria-pressed="${(testes[k] ?? '') === v}">${n}</button>`)}</div></div>`));
  desenhar();
  galeria($('[data-fotos]', d), ticket, l => { ticket.anexos = l; aoSalvar(); });
  $('[data-testes]', d).onclick = e => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    const s = b.parentElement;
    testes[s.dataset.teste] = b.dataset.v;
    for (const x of s.children) x.setAttribute('aria-pressed', x === b);
  };
  $('[data-tudo]', d).onclick = () => { for (const k of TESTES) testes[k] = 'ok'; desenhar(); };
  f.onsubmit = async e => {
    e.preventDefault();
    const dados = new FormData(f);
    try {
      await api(`tickets/${ticket.id}/triagem`, { testes, marcas: dados.getAll('marcas'), acessorios: dados.getAll('acessorios'), observacao: dados.get('observacao') }, 'PUT');
      d.close(); avisar('Triagem salva'); aoSalvar();
    } catch (erro) { avisar(erro.message, true); }
  };
}
