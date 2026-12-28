import { $, $$, api, h, icone, pintar, tentar } from './util.js';

let el = null, calar = () => {}, chave = '';

/** Reserva para quando não há arquivo de som na pasta imagen. */
function toqueSimples() {
  const ctx = new AudioContext();
  const toque = () => [0, .18, .36].forEach((t, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), t0 = ctx.currentTime + t;
    o.frequency.value = [880, 1175, 1568][i];
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(.25, t0 + .02); g.gain.exponentialRampToValueAtTime(.001, t0 + .3);
    o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + .32);
  });
  toque();
  const repete = setInterval(toque, 1800);
  return () => { clearInterval(repete); ctx.close(); };
}

/** Toca em repetição por 20 segundos ou até alguém responder. Devolve como parar. */
function tocar() {
  let parou = false, parar = () => {};
  (async () => {
    try {
      const r = await fetch('/som-alarme');
      if (!r.ok) throw 0;
      const endereco = URL.createObjectURL(await r.blob()), som = new Audio(endereco);
      som.loop = true;
      parar = () => { som.pause(); URL.revokeObjectURL(endereco); };
      if (!parou) await som.play();
    } catch { if (!parou) { parar(); parar = toqueSimples(); } }
    if (parou) parar();
  })();
  const fim = () => { if (!parou) { parou = true; clearTimeout(limite); parar(); } }, limite = setTimeout(fim, 20_000);
  return fim;
}

function fechar() { calar(); calar = () => {}; el?.remove(); el = null; chave = ''; }

// Uma folha aberta cobre o resto da página: o aviso muda para dentro dela e volta quando ela fecha.
addEventListener('camada', () => { if (el) ($$('dialog[open]').at(-1) ?? document.body).append(el); });

/** Aviso no canto, como o do Windows, mas do próprio app. Fica até alguém responder; o som para sozinho. */
export async function conferirAlarme() {
  const { tocando, fora } = await api('alarmes'), nova = tocando.map(a => a.id + a.titulo).join();
  if (!tocando.length) return fechar();
  if (nova === chave) return;
  fechar();
  chave = nova;
  el = document.createElement('aside');
  el.className = 'toque';
  el.setAttribute('role', 'alert');
  pintar(el, h`<header>${icone('agenda', 'p')}Fernando Cell</header><div class="avisos-toque">${tocando.map(a => h`<div><b>${a.titulo}</b><p>${a.texto}</p></div>`)}</div>
    <div class="escolhas"><button type="button" class="botao" data-adiar>Adiar 10 min</button><button type="button" class="botao azul" data-ok>Entendi</button></div>`);
  ($$('dialog[open]').at(-1) ?? document.body).append(el);
  const responder = r => { fechar(); tentar(() => api('alarmes/' + r, {})); };
  $('[data-adiar]', el).onclick = () => responder('adiar');
  $('[data-ok]', el).onclick = () => responder('entendi');
  // Com outra janela na frente, quem toca é o aviso de fora, que aparece por cima dela.
  if (document.hasFocus() || !fora) { calar = tocar(); api('alarmes/mostrado', {}).catch(() => {}); }
}
