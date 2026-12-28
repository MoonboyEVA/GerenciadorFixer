import { FORMAS } from './vendas.js';
import { $, $$, api, avisar, folha, h, paraCampo, reais } from './util.js';

const campo = v => v == null ? '' : (v / 100).toFixed(2).replace('.', ',');

/** Registra ou corrige o que entrou por um ticket. */
export function registrarPagamento(t, aoSalvar) {
  const pago = !!t.pago_em, entregue = t.status === 'entregue';
  const d = folha(h`<form novalidate><div class="barra"><button type="button" class="link" data-fechar>${entregue && !pago ? 'Agora não' : 'Cancelar'}</button><h2>${pago ? 'Pagamento' : 'Quanto entrou?'}</h2><button class="link forte">Salvar</button></div>
    <div class="conteudo"><p class="erro" role="alert"></p><p class="rotulo">${t.modelo}, de ${t.nome}</p>
      <div class="grupo"><label class="item">Valor recebido<input name="valor" value="${campo(t.valor)}" placeholder="R$" inputmode="decimal" autocomplete="off" maxlength="14" autofocus></label>
        <label class="item">Quando<input type="datetime-local" name="em" value="${paraCampo(t.pago_em ?? Date.now())}" max="${paraCampo(Date.now())}"></label></div>
      <div class="fichas" data-formas>${FORMAS.map(f => h`<button type="button" data-forma="${f}" aria-pressed="${t.pagamento === f}">${f}</button>`)}</div>
      <p class="nota nota-apos">Se não cobrou nada, escreva 0 no valor.</p>
      ${pago && h`<div class="grupo"><div class="item"><button type="button" class="link perigo" data-desfazer>Ainda não recebi este valor</button></div></div>`}</div></form>`, 'folha baixa');
  const f = $('form', d);
  let ocupado = false, forma = t.pagamento || '';
  $('[data-formas]', d).onclick = e => { const b = e.target.closest('button'); if (!b) return; forma = forma === b.dataset.forma ? '' : b.dataset.forma; $$('[data-forma]', d).forEach(x => x.setAttribute('aria-pressed', x.dataset.forma === forma)); };
  const mandar = async recebido => {
    if (ocupado) return;
    ocupado = true;
    try {
      const em = f.em.value ? Math.min(Date.now(), new Date(f.em.value).getTime()) : NaN;
      if (recebido && !(em > 0)) throw new Error('Escolha o dia e a hora');
      // Sem mexer no campo, a hora exata continua a mesma.
      const novo = await api(`tickets/${t.id}/pagamento`, { recebido, forma, valor: f.valor.value, em: t.pago_em && f.em.value === paraCampo(t.pago_em) ? t.pago_em : em });
      d.close();
      avisar(novo.pago_em ? `${reais(novo.valor)} no Faturamento` : recebido ? 'Entregue sem cobrança' : 'Tirado do Faturamento');
      aoSalvar();
    } catch (e) { $('.erro', d).textContent = e.message; } finally { ocupado = false; }
  };
  f.onsubmit = e => { e.preventDefault(); mandar(true); };
  if (pago) $('[data-desfazer]', d).onclick = () => mandar(false);
}
