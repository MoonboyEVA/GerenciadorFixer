/** As conversas podem morar numa janela separada. As duas janelas se falam por este canal, sem passar pelo servidor. */
export const solta = location.search === '?conversas';
const canal = new BroadcastChannel('fernando-cell'), ouvintes = {};
let aberta = false, janela = null;

export const dizer = (tipo, dado) => canal.postMessage({ tipo, dado });
export const ouvir = (tipo, fn) => { ouvintes[tipo] = fn; };
export const estaSolta = () => aberta;
export const sempreSolta = {
  get valor() { return localStorage.getItem('conversas-solta') === '1'; },
  set valor(v) { localStorage.setItem('conversas-solta', v ? '1' : '0'); },
};

canal.onmessage = ({ data: { tipo, dado } }) => {
  if (!solta && (tipo === 'abriu' || tipo === 'fechou')) { aberta = tipo === 'abriu'; dispatchEvent(new Event('conversas-janela')); }
  if (solta && tipo === 'procura') dizer('abriu');
  if (solta && tipo === 'fechar') close();
  if (solta && tipo === 'foco') focus();
  ouvintes[tipo]?.(dado);
};

/** Abre, ou traz para a frente se já existe. Devolve false se o navegador não deixou. */
export function soltar(telefone) {
  if (telefone) localStorage.setItem('conversas-abrir', telefone);
  if (aberta) { janela?.focus(); dizer('foco'); if (telefone) dizer('conversa', telefone); return true; }
  let m;
  try { m = JSON.parse(localStorage.getItem('conversas-medidas')); } catch {}
  // Se o monitor de antes não existe mais, volta para um lugar visível.
  const cabe = m && m.x > -m.w + 80 && m.x < screen.availLeft + screen.availWidth - 80 && m.y >= 0 && m.y < screen.availHeight - 80;
  janela = open('/?conversas', 'conversas', `popup,width=${m?.w ?? 900},height=${m?.h ?? 720}${cabe ? `,left=${m.x},top=${m.y}` : ''}`);
  if (!janela) return false;
  aberta = true;
  return true;
}
export const recolher = () => dizer('fechar');

if (solta) {
  document.title = 'Conversas · Fernando Cell'; // título diferente: o guardião procura a janela principal pelo nome exato
  document.documentElement.classList.add('solta');
  dizer('abriu');
  addEventListener('pagehide', () => {
    localStorage.setItem('conversas-medidas', JSON.stringify({ x: screenX, y: screenY, w: innerWidth, h: innerHeight }));
    dizer('fechou');
  });
} else dizer('procura');
