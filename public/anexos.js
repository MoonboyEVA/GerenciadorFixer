import { $, api, avisar, folha, h, icone, perguntar, pintar, quando, tentar } from './util.js';
import { reduzir } from './imagem.js';

const tamanho = n => n > 1048576 ? `${(n / 1048576).toFixed(n > 1e7 ? 0 : 1).replace('.', ',')} MB` : `${Math.ceil(n / 1024)} KB`;
const ETAPA = { fila: 'Na entrada', conserto: 'No conserto', pronto: 'Pronto', entregue: 'Na entrega' };

const mandar = (url, corpo, progresso) => new Promise((ok, falha) => {
  const x = new XMLHttpRequest();
  x.open('POST', url);
  x.setRequestHeader('Content-Type', 'application/octet-stream');
  x.upload.onprogress = e => e.lengthComputable && progresso(Math.round(e.loaded / e.total * 100));
  x.onload = () => { try { const d = JSON.parse(x.responseText); x.status < 300 ? ok(d) : falha(new Error(d.erro)); } catch { falha(new Error('Não consegui salvar o arquivo')); } };
  x.onerror = () => falha(new Error('O envio foi interrompido. O arquivo pode passar de 500 MB.'));
  x.send(corpo);
});

const paraBlob = b64 => new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))]);

/** Um quadro do vídeo vira a miniatura. Se o Windows não abrir o formato, fica só o ícone. */
async function quadro(arquivo) {
  // Em computador ocupado o vídeo pode falhar ao abrir; uma segunda tentativa costuma bastar.
  return await tentarQuadro(arquivo) ?? (await new Promise(r => setTimeout(r, 400)), await tentarQuadro(arquivo));
}
function tentarQuadro(arquivo) {
  return new Promise(ok => {
    const v = document.createElement('video'), url = URL.createObjectURL(arquivo);
    let reserva = null; // o primeiro quadro, caso não dê para avançar
    const fim = () => { clearTimeout(prazo); v.onerror = v.onseeked = v.onloadeddata = null; v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); ok(reserva); };
    const prazo = setTimeout(fim, 8000);
    const capturar = () => {
      if (!v.videoWidth) return;
      const k = 240 / Math.max(v.videoWidth, v.videoHeight), c = document.createElement('canvas');
      c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      reserva = c.toDataURL('image/jpeg', .7).split(',')[1];
    };
    v.muted = true; v.preload = 'auto';
    v.onloadeddata = () => { capturar(); v.currentTime = Math.min(.5, (v.duration || 1) / 2); };
    v.onseeked = () => { capturar(); fim(); };
    v.onerror = fim;
    v.src = url;
  });
}

let galerias = []; // candidatas ao Ctrl+V: vale a que está na folha aberta ou, sem folha, a da ficha
document.addEventListener('paste', e => {
  const arqs = [...e.clipboardData.files];
  const aberta = [...document.querySelectorAll('dialog[open]')].at(-1);
  galerias = galerias.filter(g => g.el.isConnected);
  const ativa = galerias.find(g => !aberta || aberta.contains(g.el));
  if (!arqs.length || !ativa) return;
  e.preventDefault();
  ativa.adicionar(arqs);
});

/** Fotos e vídeos de um ticket. aoMudar recebe a lista nova. */
export function galeria(el, ticket, aoMudar) {
  let lista = ticket.anexos;
  const subindo = [];
  el.classList.add('galeria');

  const desenhar = () => pintar(el, h`${lista.map(a => h`<button class="foto" data-ver="${a.id}" aria-label="${a.tipo === 'video' ? 'Vídeo' : 'Foto'}, ${quando(a.criado_em)}">
      ${a.tem_mini ? h`<img src="/api/anexos/${a.id}/mini" alt="" loading="lazy" decoding="async">` : icone('video')}
      ${a.tipo === 'video' && h`<span class="play">${icone('play', 'p')}</span>`}</button>`)}
    ${subindo.map(s => h`<div class="foto subindo"><span>${s.p}%</span></div>`)}
    <label class="foto nova">${icone('camera')}<span>Adicionar</span><input type="file" accept="image/*,video/*" multiple hidden></label>`);

  async function um(arquivo) {
    const s = { p: 0 };
    subindo.push(s); desenhar();
    try {
      let corpo = arquivo, mini;
      if (/^image\//.test(arquivo.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(arquivo.name)) {
        const r = await reduzir(arquivo, 1920, 240);
        corpo = paraBlob(r.imagem); mini = r.miniatura;
      } else mini = await quadro(arquivo);
      const a = await mandar(`/api/tickets/${ticket.id}/anexos`, corpo, p => {
        if (p !== s.p) { s.p = p; const m = el.querySelectorAll('.subindo span')[subindo.indexOf(s)]; if (m) m.textContent = p + '%'; }
      });
      if (mini) { await api(`anexos/${a.id}/mini`, { mini }, 'PUT'); a.tem_mini = 1; }
      lista = [...lista, a];
      aoMudar(lista);
    } catch (e) { avisar(e.message, true); }
    subindo.splice(subindo.indexOf(s), 1); desenhar();
  }
  // Um de cada vez: vários vídeos juntos travariam um computador simples.
  let fila = Promise.resolve();
  const adicionar = arqs => { for (const a of arqs) fila = fila.then(() => um(a)); };

  el.onchange = e => { adicionar([...e.target.files]); };
  el.ondragover = e => { e.preventDefault(); el.classList.add('soltar'); };
  el.ondragleave = () => el.classList.remove('soltar');
  el.ondrop = e => { e.preventDefault(); el.classList.remove('soltar'); adicionar([...e.dataTransfer.files]); };
  el.onclick = e => { const b = e.target.closest('[data-ver]'); if (b) ver(lista.findIndex(a => a.id === Number(b.dataset.ver))); };
  galerias = [...galerias.filter(g => g.el.isConnected && g.el !== el), { el, adicionar }];
  desenhar();

  function ver(i) {
    const d = folha(h`<div class="miolo"><div class="barra"><button class="link" data-fechar>Fechar</button><h2></h2><button class="link perigo" data-apagar>Excluir</button></div>
      <div class="palco"></div><div class="pe legenda"><button class="redondo voltar" data-passo="-1" aria-label="Anterior">${icone('seta')}</button><p></p>
      <a class="botao" download>Salvar cópia</a><button class="redondo" data-passo="1" aria-label="Próximo">${icone('seta')}</button></div></div>`, 'folha visor');
    const mostrar = () => {
      const a = lista[i], url = '/api/anexos/' + a.id, palco = $('.palco', d);
      $('h2', d).textContent = `${i + 1} de ${lista.length}`;
      $('.legenda p', d).textContent = `${ETAPA[a.situacao]}, ${quando(a.criado_em)} · ${tamanho(a.tamanho)}`;
      $('a', d).href = url + '?baixar=1';
      $('[data-passo="-1"]', d).disabled = !i;
      $('[data-passo="1"]', d).disabled = i === lista.length - 1;
      pintar(palco, a.tipo === 'video' ? h`<video src="${url}" controls preload="metadata"></video>` : h`<img src="${url}" alt="Foto do aparelho">`);
      const v = $('video', palco);
      if (v) v.onerror = () => { if (v.isConnected) pintar(palco, h`<div class="vazio">${icone('video')}<h2>Este formato não abre aqui</h2><p>O vídeo está guardado. Use Salvar cópia e abra no reprodutor do Windows.</p></div>`); };
    };
    d.addEventListener('close', () => pintar($('.palco', d), ''));
    d.addEventListener('keydown', e => { const p = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (p && e.target.tagName !== 'VIDEO' && lista[i + p]) { i += p; mostrar(); } });
    d.addEventListener('click', async e => {
      const passo = e.target.closest('[data-passo]');
      if (passo) { i += Number(passo.dataset.passo); mostrar(); }
      if (e.target.closest('[data-apagar]') && await perguntar({ titulo: 'Excluir este arquivo?', texto: 'Ele deixa de fazer parte do registro do aparelho. Não dá para desfazer.', sim: 'Excluir', perigo: true })) tentar(async () => {
        const a = lista[i];
        pintar($('.palco', d), ''); // solta o vídeo antes de apagar o arquivo
        await api('anexos/' + a.id, {}, 'DELETE');
        lista = lista.filter(x => x !== a);
        aoMudar(lista); desenhar();
        if (!lista.length) return d.close();
        i = Math.min(i, lista.length - 1); mostrar();
      });
    });
    mostrar();
  }
}
