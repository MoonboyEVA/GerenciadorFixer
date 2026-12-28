import { cpf, fone, h, pintar, quando, reais } from './util.js';

/** Comprovante de entrada em uma folha. A descrição fica de fora de propósito: pode ter a senha do aparelho. */
export function imprimirComprovante(t, numero) {
  const el = document.createElement('section'), linha = (r, v) => v && h`<tr><th>${r}</th><td>${v}</td></tr>`;
  el.className = 'comprovante';
  pintar(el, h`<header><img src="icone.png" alt=""><div><h1>Fernando Cell</h1><p>Comprovante de entrada ${numero}</p></div></header>
    <table>${linha('Entrada', new Date(t.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }))}
      ${linha('Cliente', t.nome)}${linha('CPF', t.cpf && cpf(t.cpf))}${linha('Telefone', fone(t.telefone))}${linha('Aparelho', t.modelo)}
      ${linha('Problema', t.problemas.join(', '))}${linha('Marcas de uso', t.triagem?.marcas.join(', '))}${linha('Deixou junto', t.triagem?.acessorios.join(', '))}
      ${linha('Previsão', t.previsao && quando(t.previsao))}${linha('Valor', t.valor != null && reais(t.valor))}</table>
    <div class="assinaturas"><span>Cliente</span><span>Fernando Cell</span></div>`);
  document.body.append(el);
  addEventListener('afterprint', () => el.remove(), { once: true });
  const img = el.querySelector('img');
  (img.complete ? Promise.resolve() : img.decode().catch(() => {})).then(() => print());
}
