import { $, api, folha, h, icone, perguntar, pintar, reais, sugerir, tentar } from './util.js';
import { comMaoDeObra, contaDe } from './orcamento.js';

/** Peças do estoque usadas no conserto. Mudou alguma, oferece acertar o valor do serviço. */
export async function mostrarPecas(el, t, aoMudar) {
  const lista = await api(`tickets/${t.id}/pecas`).catch(() => []);
  pintar(el, h`${lista.map(p => h`<div class="item"><span class="meio"><b>${p.nome}</b><small>${reais(p.preco)} · ${p.estoque > 0 ? 'Ainda tem ' + p.estoque : 'Acabou no estoque'}</small></span><span class="valor">${p.qtd > 1 && p.qtd + ' x'}</span><button class="link perigo" data-tirar="${p.id}">Tirar</button></div>`)}<button class="item" data-usar><span class="link">Usar uma peça</span></button>`);
  const mexer = (produto, qtd, semEstoque) => tentar(async () => { await api(`tickets/${t.id}/pecas`, { produto, qtd, semEstoque }); if (el.isConnected) await mostrarPecas(el, t, aoMudar); await acertarValor(); });
  async function acertarValor() {
    const pecas = await api(`tickets/${t.id}/pecas`), conta = contaDe(pecas, t);
    if (t.pago_em || t.status === 'entregue' || !pecas.length || conta === t.valor) return;
    const com = comMaoDeObra(t) ? `As peças com ${comMaoDeObra(t)} somam` : 'As peças somam';
    if (!await perguntar({ titulo: 'Mudar o valor do serviço?', texto: `${com} ${reais(conta)}. ${t.valor == null ? 'O ticket está sem valor.' : `O ticket está com ${reais(t.valor)}.`}`, sim: 'Mudar', nao: 'Deixar assim' })) return;
    await api(`tickets/${t.id}/pagamento`, { recebido: false, valor: (conta / 100).toFixed(2).replace('.', ',') });
    aoMudar();
  }
  el.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tirar) return mexer(Number(b.dataset.tirar), -1);
    const d = folha(h`<div class="barra"><button type="button" class="link" data-fechar>Cancelar</button><h2>Usar uma peça</h2><span></span></div>
      <div class="conteudo alto"><label class="busca">${icone('busca', 'p')}<input placeholder="Nome ou código da peça" autocomplete="off" autofocus aria-label="Peça"></label><p class="nota">Sai do estoque na hora.</p></div>`, 'folha baixa');
    sugerir($('input', d), async q => (await api('estoque/achar?q=' + encodeURIComponent(q))).map(p => ({ ...p, titulo: p.nome, detalhe: `${reais(p.preco)} · ${p.estoque > 0 ? 'tem ' + p.estoque : 'zerado'}` })), async p => {
      d.close();
      const sem = p.estoque < 1;
      if (sem && !await perguntar({ titulo: 'Usar mesmo assim?', texto: `O estoque diz que não tem mais ${p.nome}. A quantidade vai ficar negativa até alguém contar.`, sim: 'Usar' })) return;
      mexer(p.id, 1, sem);
    }, 1);
  };
}
