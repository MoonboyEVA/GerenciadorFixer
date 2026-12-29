/** Descobre se uma peça serve em um aparelho, pelo nome que a loja escreve: "FRONTAL G10 G20 G30" serve no Moto G20. */
import { marcaDe } from './categorias.js';
import { limpar } from './regras.js';

/** O grupo do estoque que resolve cada problema da lista do ticket. */
const PECA_DO_PROBLEMA = [
  [/tela|display|frontal/, 'Telas'], [/bateria/, 'Baterias'], [/conector de carga|nao carrega/, 'Conectores de carga'], [/camera/, 'Lentes de câmera'],
];
export const gruposDoProblema = problemas => [...new Set(problemas.map(p => PECA_DO_PROBLEMA.find(([re]) => re.test(limpar(p)))?.[1]).filter(Boolean))];

const MARCAS = new Set(['iphone', 'galaxy', 'samsung', 'moto', 'motorola', 'redmi', 'poco', 'xiaomi', 'realme', 'lg', 'infinix', 'zenfone']);
const VERSOES = new Set(['pro', 'plus', 'max', 'ultra', 'lite', 'play', 'power', 'fusion', 'vision', 'prime', 'core', 'mini', 'fe', 'neo']);
const SEM_NUMERO = new Set(['x', 'xr', 'xs', 'se', 'air', 'one', 'velvet']);

/** "Redmi Note 11 11S" vira [{ nome: 'note 11' }, { nome: 'note 11s' }], cada um com as versões (pro, plus) e a rede (4g, 5g). */
export function modelosEm(texto) {
  const t = limpar(texto).replace(/\d+ ?(gb|tb)\b/g, ' ').replace(/\+/g, ' plus ').replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(iph)\w*/g, 'iphone').replace(/\b(redmi|note)(\d)/g, '$1 $2').replace(/(\d)(play|plus|pro)\b/g, '$1 $2').replace(/([a-z]?\d{2})([45]g)\b/g, '$1 $2');
  const lista = [];
  let linha = '', de = '', atual = null;
  for (const p of t.split(' ').filter(Boolean)) {
    if (MARCAS.has(p)) { linha = ''; atual = null; de = p; continue; }
    if (p === 'note' || p === 'edge') { linha = p + ' '; atual = null; continue; }
    if (/^[45]g$/.test(p)) { if (atual) atual.rede = p; continue; }
    if (VERSOES.has(p)) { if (atual) atual.versao.push(p); continue; }
    const codigo = de === 'iphone' ? p.replace(/^(\d+)g$/, '$1') : p;
    if (/^[a-z]{0,2}\d{1,3}[a-z]{0,2}$/.test(codigo) || SEM_NUMERO.has(codigo)) lista.push(atual = { nome: (/^\d/.test(codigo) ? linha : '') + codigo, de, versao: [], rede: '' });
    else atual = null;
  }
  return lista;
}

// "Xiaomi 12" e "Redmi 12" são aparelhos diferentes; "Xiaomi Note 11" e "Redmi Note 11" são o mesmo.
const outraLinha = (a, b) => /^\d/.test(a.nome) && a.de && b.de && a.de !== b.de;
const chave = m => m.nome + '|' + [...m.versao].sort().join(' ');
/** Devolve uma função que diz se o produto serve no aparelho escrito no ticket. */
export function serveNo(aparelho) {
  const m = modelosEm(aparelho)[0], marca = marcaDe('Tela ' + aparelho);
  return produto => !!m && modelosEm(produto).some(p => {
    const dele = marcaDe(produto);
    return chave(p) === chave(m) && !outraLinha(p, m) && (!p.rede || !m.rede || p.rede === m.rede) && (!marca || !dele || marca === dele);
  });
}
