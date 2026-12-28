import { api, cpf, fone, h, pintar, reais, tentar } from './util.js';

const momento = em => new Date(em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const linha = (r, v) => v && h`<tr><th>${r}</th><td>${v}</td></tr>`;

/** Ordem de serviço em uma folha. A descrição fica de fora de propósito: pode ter a senha do aparelho. */
export const imprimirComprovante = (t, numero) => imprimir('Ordem de serviço ' + numero, h`
  <table>${linha('Entrada', momento(t.criado_em))}
    ${linha('Cliente', t.nome)}${linha('CPF', t.cpf && cpf(t.cpf))}${linha('Telefone', fone(t.telefone))}${linha('Aparelho', t.modelo)}
    ${linha('Problema', t.problemas.join(', '))}${linha('Marcas de uso', t.triagem?.marcas.join(', '))}${linha('Deixou junto', t.triagem?.acessorios.join(', '))}
    ${linha('Previsão', t.status !== 'entregue' && t.previsao && momento(t.previsao))}${linha('Valor', t.valor != null && reais(t.valor))}
    ${linha('Pagamento', t.pago_em && `Recebido em ${momento(t.pago_em)}${t.pagamento ? ', ' + t.pagamento : ''}`)}</table>`, true);

/** Venda, ou ordem de serviço do programa antigo. */
export function imprimirRecibo(v) {
  const paga = v.situacao === 'paga', cheio = v.itens.reduce((s, i) => s + Math.round(i.qtd * i.unitario), 0), feito = cheio - v.itens.reduce((s, i) => s + i.total, 0);
  // No SMB o total de cada item já vem com o desconto, da venda ou do próprio item: no papel vai o preço cheio e ele uma vez só.
  const desconto = v.smb && Math.abs(feito - v.desconto) > 5 ? Math.max(0, feito) : v.desconto, total = cheio - desconto;
  const soma = (r, x) => h`<tr><th>${r}</th><th>${reais(x)}</th></tr>`;
  return imprimir(v.os ? 'Ordem de serviço nº ' + v.os : 'Recibo nº ' + v.numero, h`
    <table>${linha('Data', momento(v.em))}${linha('Cliente', v.cliente)}${linha('Telefone', v.telefone && fone(v.telefone))}${linha('Aparelho', v.aparelho)}${linha('Problema', v.problema)}</table>
    <table class="itens">${v.itens.map(i => h`<tr><td>${i.qtd} x ${i.nome}</td><td>${reais(Math.round(i.qtd * i.unitario))}</td></tr>`)}${desconto > 0 && h`<tr><td>Desconto</td><td>- ${reais(desconto)}</td></tr>`}
      ${v.itens.length > 0 && (!paga || Math.abs(total - v.valor) > 5) && soma('Total', total)}${paga && soma('Total recebido', v.valor)}</table>
    ${paga && h`<p class="pago">Pagamento: ${v.pagamentos.length > 1 ? v.pagamentos.map(p => `${p.forma} ${reais(p.valor)}`).join(', ') : v.pagamento || 'não informado'}</p>`}`, !!v.os);
}

const imprimir = (titulo, conteudo, ordem) => tentar(async () => {
  const loja = await api('loja'), el = document.createElement('section');
  document.querySelectorAll('.comprovante').forEach(x => x.remove());
  el.className = 'comprovante';
  pintar(el, h`<header><img src="icone.png" alt=""><div><h1>Fernando Cell</h1><p>${titulo}</p></div>${loja.dados && h`<p class="dados">${loja.dados}</p>`}</header>
    ${conteudo}
    ${ordem && loja.garantia && h`<p class="garantia">${loja.garantia}</p>`}
    <div class="assinaturas">${ordem && h`<span>Cliente</span>`}<span>Fernando Cell</span></div>`);
  document.body.append(el);
  addEventListener('afterprint', () => el.remove(), { once: true });
  await el.querySelector('img').decode().catch(() => {});
  print();
});
