// Modelos comuns, só para sugerir enquanto se digita. Os que a loja já atendeu aparecem primeiro.
const com = (prefixo, lista) => lista.split(',').map(m => `${prefixo} ${m.trim()}`);
export const APARELHOS = [
  ...com('iPhone', '6s, 7, 7 Plus, 8, 8 Plus, X, XR, XS, XS Max, SE, 11, 11 Pro, 11 Pro Max, 12, 12 mini, 12 Pro, 12 Pro Max, 13, 13 mini, 13 Pro, 13 Pro Max, 14, 14 Plus, 14 Pro, 14 Pro Max, 15, 15 Plus, 15 Pro, 15 Pro Max, 16, 16e, 16 Plus, 16 Pro, 16 Pro Max, 17, 17 Pro, 17 Pro Max, Air'),
  ...com('Galaxy', 'A01, A02s, A03, A03s, A04, A04e, A04s, A05, A05s, A06, A10, A10s, A11, A12, A13, A14, A15, A16, A20, A20s, A21s, A22, A23, A24, A25, A26, A30, A30s, A31, A32, A33, A34, A35, A36, A50, A51, A52, A52s, A53, A54, A55, A56, A70, A71, A72, A73, M12, M13, M14, M15, M21s, M22, M23, M31, M32, M34, M35, M51, M52, M53, M54, M55, S10, S10e, S10+, S20, S20 FE, S20+, S20 Ultra, S21, S21 FE, S21+, S21 Ultra, S22, S22+, S22 Ultra, S23, S23 FE, S23+, S23 Ultra, S24, S24 FE, S24+, S24 Ultra, S25, S25+, S25 Ultra, S25 Edge, Note 10, Note 10+, Note 20, Note 20 Ultra, Z Flip 3, Z Flip 4, Z Flip 5, Z Flip 6, Z Fold 4, Z Fold 5, J5 Prime, J6, J7 Prime, J8, Tab A7, Tab A8, Tab A9'),
  ...com('Moto', 'E7, E13, E14, E15, E20, E22, E32, E40, G04, G04s, G05, G06, G8, G8 Play, G8 Plus, G8 Power, G9 Play, G9 Plus, G9 Power, G10, G13, G14, G15, G20, G22, G23, G24, G30, G31, G32, G34, G35, G41, G42, G50, G51, G52, G53, G54, G55, G56, G60, G60s, G62, G71, G73, G75, G82, G84, G85, G86, G100, G200, One Fusion, One Vision'),
  ...com('Motorola Edge', '20, 20 Lite, 20 Pro, 30, 30 Neo, 30 Ultra, 40, 40 Neo, 50, 50 Fusion, 50 Neo, 50 Ultra, 60, 60 Fusion, 60 Pro'),
  ...com('Redmi', '9, 9A, 9C, 10, 10A, 10C, 12, 12C, 13, 13C, 14C, 15C, A1, A2, A3, A5, Note 8, Note 8 Pro, Note 9, Note 9S, Note 9 Pro, Note 10, Note 10S, Note 10 Pro, Note 11, Note 11S, Note 11 Pro, Note 12, Note 12S, Note 12 Pro, Note 13, Note 13 Pro, Note 13 Pro+, Note 14, Note 14 Pro, Note 14 Pro+'),
  ...com('Poco', 'C65, C75, F3, F4, F5, F6, M3, M4 Pro, M5, M5s, M6 Pro, X3, X3 Pro, X4 Pro, X5, X5 Pro, X6, X6 Pro, X7, X7 Pro'),
  ...com('Xiaomi', '11 Lite, 11T, 12, 12 Lite, 12T, 13, 13 Lite, 13T, 14, 14T, 15'),
  ...com('Realme', 'C11, C21, C25, C30, C33, C35, C51, C53, C55, C61, C67, C75, 7, 8, 9, 10, 11, 12'),
  ...com('LG', 'K22, K41S, K51S, K52, K61, K62, Velvet'), ...com('Zenfone', '6, 7, 8, 9, 10, Max'), ...com('Infinix', 'Hot 30, Hot 40, Hot 50, Note 30, Note 40, Smart 8, Smart 9'),
  ...com('iPad', '7, 8, 9, 10, Air, mini, Pro'), 'Tablet', 'Notebook',
];
export const SERVICOS = ['Troca de tela', 'Troca de bateria', 'Conector de carga', 'Orçamento', 'Retirada', 'Troca de câmera', 'Tampa traseira', 'Película', 'Limpeza', 'Desoxidação', 'Formatação', 'Atualização de sistema', 'Troca de alto-falante', 'Troca de microfone', 'Reparo de placa', 'Não liga', 'Não carrega'];
const QUANDO = ['hoje', 'amanhã', 'depois de amanhã', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

import { limpar } from './regras.js';

/** Cada palavra digitada precisa começar uma palavra do candidato: "ip 13 p" acha "iPhone 13 Pro". */
export function filtrar(lista, q, max = 7) {
  const ps = limpar(q).split(/\s+/).filter(Boolean), inteiro = ps.join(' '), vistos = new Set(), r = [];
  if (!ps.length) return [];
  lista.forEach((texto, i) => {
    const l = limpar(texto), pal = l.split(/\s+/);
    if (l === inteiro || vistos.has(l)) return;
    let k = 0;
    if (!ps.every(p => { while (k < pal.length && !pal[k].startsWith(p)) k++; return k++ < pal.length; })) return;
    vistos.add(l);
    r.push([l.startsWith(inteiro) ? 0 : 1, i, texto]);
  });
  return r.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, max).map(x => x[2]);
}

/** Completa o fim da frase do agendamento rápido: olha as três últimas palavras, depois duas, depois uma. */
export function completarFrase(frase, { modelos, clientes }) {
  const palavras = frase.split(/\s+/).filter(Boolean);
  if (!palavras.length || /\s$/.test(frase)) return [];
  for (let n = Math.min(3, palavras.length); n; n--) {
    const trecho = palavras.slice(-n).join(' ');
    if (trecho.length < 2 || /^\d+$/.test(trecho)) continue;
    const r = [...(n === 1 ? filtrar(QUANDO, trecho, 2).map(texto => ({ texto, tipo: 'Quando' })) : []), ...filtrar(clientes, trecho, 3).map(texto => ({ texto, tipo: 'Cliente' })),
      ...filtrar(modelos, trecho, 4).map(texto => ({ texto, tipo: 'Aparelho' })), ...filtrar(SERVICOS, trecho, 3).map(texto => ({ texto: texto.toLowerCase(), tipo: 'Serviço' }))];
    if (r.length) return r.slice(0, 7).map(x => ({ ...x, tira: frase.length - frase.lastIndexOf(palavras.at(-n), frase.length - trecho.length) }));
  }
  return [];
}
