/** Descobre o grupo e a marca de um produto pelo nome, do jeito que a loja escreve. A primeira regra que serve, vale. */
import { limpar } from './regras.js';

const GRUPOS = [
  ['Serviços', /^codigo ordem de servico|^vale presente/],
  ['Películas', /\bpel[iu]\w*ulas?\b/],
  ['Telas', /^(frontal|tela|display)\b/],
  ['Conectores de carga', /\b(doc de carga|flex|conector de carga|conector doc)\b/],
  ['Cabos', /^cabos?\b/],
  ['Capas', /^(capa|capas|capinha|case|capatrans)\b(?! para chuva)/],
  ['Chips', /^chip\b/],
  ['Pilhas', /\bpilhas?\b|^baterias? (9v|para controles?)/],
  ['Baterias', /^bateria\b/],
  ['Power banks', /power ?bank|carregador portatil/],
  ['Carregadores e fontes', /\b(carregador|fonte)\b/],
  ['Pen drives e cartões', /pen ?drive|cartao de memoria|memory card/],
  ['Suportes', /\bsuporte\b|^tripe\b|pau de self|^ventosa/],
  ['Caixas de som', /^caixa de som/],
  ['Fones e microfones', /\bfone\b|microfone|intercomunicador/],
  ['Lentes de câmera', /^lente\b/],
  ['Informática', /\b(mouse|teclado|hub usb)\b/],
  ['Relógios', /^relogio\b/],
  ['Adaptadores', /^(adaptador|conversor|conector|auxiliar|av2|mini hdmi)\b/],
];
export const OUTROS = 'Variedades';
export const NOMES_GRUPOS = [...GRUPOS.map(g => g[0]), OUTROS];

// Escritas diferentes da mesma marca viram uma só.
const MARCAS = [
  ['Kaidi', /\bkaidi\b/], ["H'maston", /\bh\W{0,2}maston\b/], ['Lelong', /\blelong\b/], ['JBL', /\bjbl\b/], ['Hi Turbo', /\bhi ?turbo\b/], ['Imenso', /\bimenso\b/], ['SanDisk', /\bsandisk\b/],
  ['Kingo', /\bkingo\b/], ['Ltomex', /\bltomex\b/], ['It-Blue', /\bit\W{0,2}blue\b/], ['Lemox', /\blemox\b/], ['Tomate', /\btomate\b/], ['Inova', /\binova\b/], ['Minimen', /\bminimen\b/], ['Exbom', /\bexbom\b/],
  ['Knup', /\bknup\b/], ['X-Mart', /\bx-mart\b/], ['Relongs', /\brelongs\b/], ['Grasep', /\bgrasep\b/], ['Stanley', /\bstan?ley\b/], ['Dell', /\bdell\b/], ['JK', /\bjk\b/],
  ['Vivo', /\bvivo\b/], ['Claro', /\bclaro\b/], ['TIM', /\btim\b/],
  ['Apple', /\b(iph\w*|ios|apple|airpods)\b/], ['Samsung', /\bsa?[mn]su[nb]g\b/], ['Motorola', /\b(motorola|moto(?=[ g]))/], ['Realme', /\brealme\b/], ['Xiaomi', /\b(xiaomi|redi?mi|remi|poco|mi ?(\d|a\d))/], ['LG', /\b(lg|k\d\ds)\b/],
];
// Só para peças, capas e películas: o modelo sozinho já diz de quem é o aparelho.
const PELO_MODELO = [
  ['Samsung', /\bnote ?\d+ plu/], ['Xiaomi', /\b(\d{1,2}[ac]|x7 pro|m4 pro|note ?(\d|1[0-5])s?)\b/], ['Apple', /\b1[1-7] ?(pro|plus)\b|\bx[sr]\b/],
  ['Motorola', /\b[eg]\d{1,3}s?\b|\b(nh|nt|pc|jk) ?\d\d\b/], ['Samsung', /\b[ajsm]\d{1,3}[se]?\b/],
];
const DE_APARELHO = new Set(['Películas', 'Telas', 'Conectores de carga', 'Capas', 'Baterias']);
const achar = (lista, t) => lista.find(([, re]) => re.test(t))?.[0] ?? '';

export const grupoDe = nome => achar(GRUPOS, limpar(nome).replace(/\s+/g, ' ').trim()) || OUTROS;
/** escrita: o que estava no campo de marca do programa antigo. */
export function marcaDe(nome, escrita = '') {
  const n = limpar(nome).replace(/\s+/g, ' '), grupo = grupoDe(nome), e = achar(MARCAS, limpar(escrita)), CELULARES = ['Apple', 'Samsung', 'Motorola', 'Realme', 'Xiaomi', 'LG'];
  // "Moto" em suporte ou capa de chuva é motocicleta.
  const daLista = l => l.filter(([m]) => m !== 'Motorola' || DE_APARELHO.has(grupo) || /motorola/.test(n));
  // Peça e capa: vale o aparelho em que serve. Nos outros, quem fabrica.
  if (DE_APARELHO.has(grupo)) {
    const primeiro = CELULARES.map(m => [m, n.search(MARCAS.find(x => x[0] === m)[1])]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1])[0];
    return primeiro?.[0] ?? (achar(PELO_MODELO, n) || e);
  }
  return achar(daLista(MARCAS), n) || (CELULARES.includes(e) ? '' : e); // "Samsung" escrito em um suporte não ajuda ninguém
}
