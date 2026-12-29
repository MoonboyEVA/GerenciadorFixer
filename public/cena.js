/**
 * A arte da tela inicial: um celular na frente de duas engrenagens que encaixam de verdade, em 3D, sem biblioteca.
 * Desenha 30 vezes por segundo na placa de vídeo e para com a janela atrás de outra. Sem placa de vídeo, devolve null.
 */
const TAU = Math.PI * 2, { cos, sin, max, min, hypot } = Math;

/* ---------- Matrizes, por colunas ---------- */
const vezes = (a, b) => { const r = new Float32Array(16); for (let c = 0; c < 4; c++) for (let l = 0; l < 4; l++) for (let k = 0; k < 4; k++) r[c * 4 + l] += a[k * 4 + l] * b[c * 4 + k]; return r; };
const mover = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const girarX = a => new Float32Array([1, 0, 0, 0, 0, cos(a), sin(a), 0, 0, -sin(a), cos(a), 0, 0, 0, 0, 1]);
const girarY = a => new Float32Array([cos(a), 0, -sin(a), 0, 0, 1, 0, 0, sin(a), 0, cos(a), 0, 0, 0, 0, 1]);
const girarZ = a => new Float32Array([cos(a), sin(a), 0, 0, -sin(a), cos(a), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const lente = (angulo, perto, longe) => { const f = 1 / Math.tan(angulo / 2), n = 1 / (perto - longe); return new Float32Array([f, 0, 0, 0, 0, f, 0, 0, 0, 0, (perto + longe) * n, -1, 0, 0, 2 * perto * longe * n, 0]); };

/* ---------- Formas: anéis de pontos ligados um ao outro ---------- */
/** aneis: [{ p: [[x, y, z]...], neon }]. neon acende a faixa entre este anel e o próximo. */
function costurar(aneis, fecha) {
  const faces = [], n = aneis[0].p.length;
  for (let k = 0; k < aneis.length - (fecha ? 0 : 1); k++) {
    const a = aneis[k], b = aneis[(k + 1) % aneis.length];
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push([a.p[i], b.p[i], b.p[j], a.neon ?? 0], [a.p[i], b.p[j], a.p[j], a.neon ?? 0]); }
  }
  return faces;
}
const tampa = (p, neon = 0, vidro = 0) => { const c = [0, 0, p[0][2]]; return p.map((a, i) => [c, p[(i + 1) % p.length], a, neon, vidro]).map(([a, b, d, ...r]) => [a, d, b, ...r]); };

/** Cantos suaves ficam lisos e quinas continuam vivas: cada ponta junta só as faces quase no mesmo plano. */
function malha(faces) {
  const lados = faces.map(([a, b, c]) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], t = hypot(...n);
    return t < 1e-9 ? null : { n: n.map(x => x / t), t };
  });
  const pontas = new Map(), chave = p => p.map(x => Math.round(x * 5000)).join();
  faces.forEach((f, i) => { if (lados[i]) for (const p of f.slice(0, 3)) { const k = chave(p); (pontas.get(k) ?? pontas.set(k, []).get(k)).push(lados[i]); } });
  const saida = [];
  faces.forEach((f, i) => {
    const eu = lados[i];
    if (!eu) return;
    for (const p of f.slice(0, 3)) {
      const s = [0, 0, 0];
      for (const o of pontas.get(chave(p))) if (o.n[0] * eu.n[0] + o.n[1] * eu.n[1] + o.n[2] * eu.n[2] > .8) for (let k = 0; k < 3; k++) s[k] += o.n[k] * o.t;
      const t = hypot(...s) || 1;
      saida.push(...p, s[0] / t, s[1] / t, s[2] / t, f[3] ?? 0, f[4] ?? 0);
    }
  });
  return new Float32Array(saida);
}

function engrenagem(dentes, raio, grossura) {
  const passo = TAU / dentes, h = grossura / 2, b = .05, angulos = [], borda = [];
  // O dente: sobe, anda pela ponta, desce e anda pelo fundo.
  const trecho = (de, ate, r1, r2, n) => { for (let i = 0; i < n; i++) { const t = i / n; angulos.push(de + (ate - de) * t); borda.push(r1 + (r2 - r1) * t); } };
  for (let i = 0; i < dentes; i++) {
    const a = i * passo;
    trecho(a - passo * .27, a - passo * .15, raio - .13, raio + .12, 1); trecho(a - passo * .15, a + passo * .15, raio + .12, raio + .12, 5);
    trecho(a + passo * .15, a + passo * .27, raio + .12, raio - .13, 1); trecho(a + passo * .27, a + passo * .73, raio - .13, raio - .13, 6);
  }
  const anel = (r, z, neon) => ({ neon, p: angulos.map((a, i) => { const q = typeof r === 'function' ? r(borda[i]) : r; return [cos(a) * q, sin(a) * q, z]; }) });
  const furo = raio * .2, cubo = raio * .4, aro = raio - .36, fundo = h - .11;
  return malha(costurar([
    anel(furo, -h), anel(furo, h - b, 1), anel(furo + b, h), anel(cubo, h), anel(cubo + .035, h - .035), anel(cubo + .06, fundo),
    anel(aro - .06, fundo), anel(aro - .035, h - .035), anel(aro, h), anel(r => r - b, h, 1), anel(r => r, h - b), anel(r => r, -h + b, .3), anel(r => r - b, -h),
  ], true));
}

function celular(L, A, raio, grossura) {
  const h = grossura / 2, anel = (menos, z, neon) => {
    const r = raio - menos, w = L / 2 - menos, a = A / 2 - menos, p = [];
    for (const [sx, sy, de] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= 12; i++) { const t = (de + i / 12) * TAU / 4; p.push([sx * (w - r) + cos(t) * r, sy * (a - r) + sin(t) * r, z]); }
    return { p, neon };
  };
  const curva = [0, 1, 2, 3, 4, 5].map(i => i / 5 * TAU / 4), b = h * .8;
  const aneis = [...curva.map(t => anel(b * (1 - sin(t)), -h + b * (1 - cos(t)))), ...curva.map(t => anel(b * (1 - cos(t)), h - b + b * sin(t)))];
  aneis.at(-1).neon = 0;
  const luz = anel(b + .012, h + .004, 1), vidro = anel(b + .05, h + .004);
  const faces = [...costurar([...aneis, luz, vidro], false).map(f => f.with(3, f[3])), ...tampa(vidro.p, 0, 1), ...tampa([...aneis[0].p].reverse())];
  // Botões na lateral.
  for (const [y, t] of [[.95, .22], [.3, .42]]) {
    const q = (x, k) => [[x, y - t + k, -.04 + k * .4], [x, y + t - k, -.04 + k * .4], [x, y + t - k, .04 - k * .4], [x, y - t + k, .04 - k * .4]], f = q(L / 2 + .035, .02);
    faces.push(...costurar([{ p: q(L / 2 - .02, 0) }, { p: f }], false), [f[0], f[1], f[2], 0], [f[0], f[2], f[3], 0]);
  }
  return malha(faces);
}

/* ---------- Programas da placa de vídeo ---------- */
const VERT = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec2 e;
uniform mat4 uTela, uModelo, uSombra; out vec3 vP, vN, vL, vS, vT; out vec2 vE;
void main() { vec4 m = uModelo * vec4(p, 1.); vP = m.xyz; vL = p; vT = mat3(uModelo) * vec3(-p.y, p.x, 0.) * step(.98, abs(n.z)); vN = mat3(uModelo) * n; vE = e; vS = (uSombra * m).xyz * .5 + .5; gl_Position = uTela * m; }`;
const FRAG = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vP, vN, vL, vS, vT; in vec2 vE; out vec4 cor;
uniform sampler2DShadow uMapa; uniform vec3 uOlho, uTinta, uNeon, uVerde, uAzul; uniform float uClaro, uSo, uTempo, uAlisa;
float traco(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.)); }
float pilula(vec2 p, vec2 m, float r) { vec2 q = abs(p) - m + r; return length(max(q, 0.)) - r; }
// Estúdio: uma luz comprida em cima, uma faixa de lado e o chão escuro.
vec3 estudio(vec3 r, float m) {
  float cima = smoothstep(.55 - m, .55 + m, r.y) * smoothstep(1.1, .2, abs(r.x + .15));
  float lado = smoothstep(.12 + m, .02, abs(r.x + .62 - r.y * .25)) * smoothstep(-.7, -.1, r.y);
  float tras = smoothstep(.16 + m, .0, abs(r.x - .74)) * smoothstep(-.6, .3, r.y);
  vec3 base = mix(vec3(.035, .05, .065), vec3(.13, .17, .2), smoothstep(-.6, .9, r.y));
  base = mix(base, mix(vec3(.72, .74, .72), vec3(1.), smoothstep(-.8, .6, r.y)), uClaro);
  return base + vec3(1., .98, .95) * cima * 1.1 + vec3(.75, .9, 1.) * lado * 1.2 + uNeon * tras * .55 * (1. - uClaro);
}
float sombra(vec3 n, vec3 l) {
  float s = 0., v = .0012 + .004 * (1. - max(dot(n, l), 0.));
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) s += texture(uMapa, vec3(vS.xy + vec2(x, y) * 1.6 / 1024., vS.z - v));
  return s / 9.;
}
vec3 tela(vec2 p, out float acesa) {
  float a = fwidth(p.x) * 1.1, t = mod(uTempo, 9.);
  float volta = smoothstep(.2, 1.9, t), marca = smoothstep(1.7, 2.35, t), some = 1. - smoothstep(8.3, 8.9, t);
  vec3 fundo = mix(mix(vec3(.004, .010, .018), vec3(.012, .035, .055), smoothstep(-2.2, 1.8, p.y)), mix(vec3(.88, .95, .93), vec3(.80, .90, .97), smoothstep(-2., 2., p.y)), uClaro);
  vec2 c = p - vec2(0., .02);
  float r = length(c), ang = fract(atan(c.x, c.y) / 6.2832), arco = abs(r - .62) - .027;
  // Aro com a ponta arredondada, que dá a volta e então marca o conserto feito.
  vec2 ponta = .62 * vec2(sin(volta * 6.2832), cos(volta * 6.2832));
  float d = min(ang < volta ? arco : 9., min(length(c - vec2(0., .62)), length(c - ponta)) - .027);
  float trilho = smoothstep(a, -a, arco);
  vec2 A = vec2(-.27, -.01), B = vec2(-.08, -.21), C = vec2(.28, .20);
  float k = marca * 1.45, v = traco(c, A, mix(A, B, clamp(k / .45, 0., 1.)));
  if (k > .45) v = min(v, traco(c, B, mix(B, C, clamp(k - .45, 0., 1.))));
  v = marca > 0. ? v - .036 : 9.;
  float pulso = 1. + .12 * sin(uTempo * 1.7);
  vec3 verde = uVerde * some, luz = verde * (smoothstep(a, -a, min(d, v)) + (1. - uClaro) * .20 * pulso * exp(-7. * max(min(d, v), 0.)));
  float barra = smoothstep(a, -a, pilula(p + vec2(0., 1.93), vec2(.3, .018), .018));
  acesa = max(smoothstep(a, -a, min(d, v)) * some, barra * .5);
  vec3 x = mix(fundo, uClaro > .5 ? uVerde : fundo, uClaro * smoothstep(a, -a, min(d, v)) * some) + luz * (1. - uClaro);
  x = mix(x, uAzul, trilho * .13 * (1. - smoothstep(a, -a, d) * some)) + (uClaro > .5 ? -barra * .35 : barra * .3);
  // Uma linha de luz desce pela tela de vez em quando.
  x += uAzul * .05 * (1. - uClaro) * smoothstep(.5, 0., abs(p.y - 2.6 + mod(uTempo * .55, 7.)));
  return mix(x, vec3(.006), smoothstep(a, -a, pilula(p - vec2(0., 1.86), vec2(.3, .085), .085)));
}
void main() {
  vec3 n = normalize(vN), o = normalize(uOlho - vP), l = normalize(vec3(-.45, .75, .85)), r = reflect(-o, n);
  float no = max(dot(n, o), 0.), fres = pow(1. - no, 5.), neon = smoothstep(.25, .75, vE.x) , leve = vE.x * (1. - neon), acesa = 0.;
  if (vE.y > .5) {
    vec3 x = tela(vL.xy, acesa);
    if (uSo > .5) { cor = vec4(uVerde * acesa * .8, 1.); return; }
    cor = vec4(x + estudio(r, .05) * (.045 + .7 * fres) * mix(1., .55, uClaro), 1.);
    return;
  }
  if (uSo > .5) { cor = vec4(uNeon * neon, 1.); return; }
  float s = sombra(n, l), dif = max(dot(n, l), 0.) * s, ceu = .5 + .5 * n.y;
  float meio = pow(max(dot(n, normalize(l + o)), 0.), mix(70., 26., uAlisa)) * s;
  vec3 x = uTinta * (dif * mix(1.5, .42, uClaro) + mix(vec3(.22), vec3(.56, .60, .63), uClaro) * mix(.7, 1., ceu));
  vec3 f0 = mix(vec3(.30) + uNeon * .10, vec3(.045), uClaro);
  // Face torneada: riscos finos em círculo, que fazem o brilho abrir em leque a partir do eixo.
  float face = (1. - uAlisa) * smoothstep(.1, .3, length(vT)), risco = 0.;
  if (face > 0.) {
    float th = dot(normalize(vT), normalize(l + o)), th2 = dot(normalize(vT), normalize(vec3(.9, -.2, .55) + o)), raio = length(vL.xy);
    risco = (pow(max(1. - th * th, 0.), 34.) * s + pow(max(1. - th2 * th2, 0.), 60.) * .35) * (.86 + .14 * sin(raio * 190.) * smoothstep(.02, .005, fwidth(raio)));
  }
  x += estudio(r, mix(.16, .3, uAlisa)) * (f0 + (1. - f0) * fres * .6) * mix(.35, 1., s) * mix(1., mix(.22, .8, uClaro), face) + meio * mix(.45, .18, uClaro) * (1. - face);
  x += risco * face * mix(vec3(.26) + uNeon * .20, vec3(.16), uClaro);
  x += uNeon * leve * mix(.5, 0., uClaro);
  x = mix(x, uClaro > .5 ? uNeon * (.86 + .22 * dif) : uNeon * (1.05 + .25 * dif), neon);
  cor = vec4(x, 1.);
}`;
const FOLHA = `#version 300 es
out vec2 v; void main() { v = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(v * 2. - 1., 0., 1.); }`;
const BORRAR = `#version 300 es
precision highp float; in vec2 v; out vec4 cor; uniform sampler2D uImg; uniform vec2 uLado;
void main() { vec3 s = vec3(0.); float t = 0.; for (int i = -7; i <= 7; i++) { float p = exp(-float(i * i) / 18.); s += texture(uImg, v + uLado * float(i)).rgb * p; t += p; } cor = vec4(s / t, 1.); }`;
const JUNTAR = `#version 300 es
precision highp float; in vec2 v; out vec4 cor; uniform sampler2D uPerto, uLonge; uniform float uForca;
void main() { vec3 c = (texture(uPerto, v).rgb * .55 + texture(uLonge, v).rgb * .75) * uForca; c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5) - .5) / 255.; c = max(c, 0.); cor = vec4(c, max(c.r, max(c.g, c.b))); }`;
const CHAO = `#version 300 es
precision highp float; in vec2 v; out vec4 cor;
void main() { vec2 a = (v - vec2(.46, .40)) / vec2(.30, .36); cor = vec4(vec3(.16, .20, .22), 1.) * .20 * pow(max(1. - dot(a, a), 0.), 2.); }`;

const CORES = {
  escuro: { claro: 0, verde: [.12, .95, .42], azul: [.12, .58, 1], rodas: [[.04, .062, .055], [.04, .052, .07]], corpo: [.05, .06, .075] },
  claro: { claro: 1, verde: [.40, .74, .52], azul: [.42, .68, .88], rodas: [[.76, .95, .82], [.74, .90, 1]], corpo: [.90, .94, .97] },
};

let pronta; // a mesma arte serve sempre que a tela inicial volta
export function cena3d() {
  if (pronta === undefined) pronta = criar();
  pronta?.acordar();
  return pronta?.el ?? null;
}

function criar() {
  const el = document.createElement('div'), tela = document.createElement('canvas');
  el.className = 'cena viva';
  el.setAttribute('aria-hidden', 'true');
  el.append(tela);
  const gl = tela.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true });
  if (!gl) return null;

  const LADO = 680, MAPA = 1024, parado = matchMedia('(prefers-reduced-motion: reduce)');
  let g = null, tempo = 0, antes = 0, quadro = 0, espera = 0, alvo = [0, 0], olhar = [0, 0];

  function programa(v, f) {
    const p = gl.createProgram();
    for (const [tipo, texto] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(tipo); gl.shaderSource(s, texto); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    gl.linkProgram(p);
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  function forma(dados) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, dados, gl.STATIC_DRAW);
    [[3, 0], [3, 12], [2, 24]].forEach(([n, d], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, d); });
    return { vao, n: dados.length / 8 };
  }
  function imagem(lado, fundura) {
    const t = gl.createTexture(), f = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fundura === 'so' ? gl.DEPTH_COMPONENT24 : gl.RGBA8, lado, lado);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    if (fundura === 'so') { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); }
    else gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    if (fundura === 'com') { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, lado, lado); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, r); }
    return { t, f, lado };
  }
  function montar() {
    g = {
      solido: programa(VERT, FRAG), borrar: programa(FOLHA, BORRAR), juntar: programa(FOLHA, JUNTAR), chao: programa(FOLHA, CHAO), nada: gl.createVertexArray(),
      formas: [forma(engrenagem(12, 1.32, .42)), forma(engrenagem(8, .88, .42)), forma(celular(2.2, 4.3, .42, .24))],
      mapa: imagem(MAPA, 'so'), brilho: imagem(340, 'com'), meio: imagem(340), longe: imagem(96), longe2: imagem(96),
    };
  }
  function ajustarTamanho() {
    const lado = Math.round(LADO * min(2, devicePixelRatio || 1));
    if (tela.width !== lado) tela.width = tela.height = lado;
  }

  function pintar() {
    if (!g || gl.isContextLost()) return;
    ajustarTamanho();
    const c = CORES[document.documentElement.dataset.tema] ?? CORES.escuro, ang = -Math.PI * .36, giro = tempo * TAU / 34;
    const conjunto = vezes(girarX(.13 + olhar[1] * .10 + sin(tempo * .31) * .012), girarY(-.40 + olhar[0] * .16 + sin(tempo * .23) * .045));
    const em = (...m) => m.reduce(vezes, conjunto);
    const pecas = [
      { f: g.formas[0], m: em(mover(.48, .72, -.42), girarZ(ang + giro)), tinta: c.rodas[0], neon: c.verde, alisa: 0 },
      { f: g.formas[1], m: em(mover(.48 + cos(ang) * 2.2, .72 + sin(ang) * 2.2, -.42), girarZ(ang + Math.PI + Math.PI / 8 - giro * 1.5)), tinta: c.rodas[1], neon: c.azul, alisa: 0 },
      { f: g.formas[2], m: em(mover(-.98, -.08 + sin(tempo * .8) * .035, .62), girarY(.20 + sin(tempo * .45) * .13), girarX(sin(tempo * .37) * .03)), tinta: c.corpo, neon: c.azul, alisa: 1 },
    ];
    const olho = [0, 0, 12.7], camera = vezes(lente(.5236, 6, 20), mover(0, 0, -olho[2]));
    // A luz olha de cima, pela esquerda, sem perspectiva.
    const luz = vezes(new Float32Array([.27, 0, 0, 0, 0, .27, 0, 0, 0, 0, -.12, 0, 0, 0, 0, 1]), vezes(girarX(.66), girarY(.487)));
    const { p, u } = g.solido;
    const desenhar = (matriz, so) => {
      gl.useProgram(p);
      gl.uniformMatrix4fv(u.uTela, false, matriz); gl.uniformMatrix4fv(u.uSombra, false, luz);
      gl.uniform1f(u.uSo, so); gl.uniform1f(u.uClaro, c.claro); gl.uniform1f(u.uTempo, parado.matches ? 5 : tempo); gl.uniform1i(u.uMapa, 0);
      gl.uniform3fv(u.uOlho, olho); gl.uniform3fv(u.uVerde, c.verde); gl.uniform3fv(u.uAzul, c.azul);
      for (const x of pecas) { gl.uniformMatrix4fv(u.uModelo, false, x.m); gl.uniform3fv(u.uTinta, x.tinta); gl.uniform3fv(u.uNeon, x.neon); gl.uniform1f(u.uAlisa, x.alisa); gl.bindVertexArray(x.f.vao); gl.drawArrays(gl.TRIANGLES, 0, x.f.n); }
    };
    const folha = (q, destino, entra) => { gl.bindFramebuffer(gl.FRAMEBUFFER, destino?.f ?? null); const l = destino?.lado ?? tela.width; gl.viewport(0, 0, l, l); gl.useProgram(q.p); gl.bindVertexArray(g.nada); entra?.(q.u); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    const ligar = (n, t) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t); };
    const limpar = (destino, l) => { gl.bindFramebuffer(gl.FRAMEBUFFER, destino); gl.viewport(0, 0, l, l); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); };

    gl.clearColor(0, 0, 0, 0); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    ligar(0, null);
    limpar(g.mapa.f, MAPA); desenhar(luz, 1);
    ligar(0, g.mapa.t);
    if (!c.claro) {
      limpar(g.brilho.f, g.brilho.lado); desenhar(camera, 1);
      gl.disable(gl.DEPTH_TEST);
      const borrar = (de, para, x, y) => folha(g.borrar, para, u => { ligar(0, de.t); gl.uniform1i(u.uImg, 0); gl.uniform2f(u.uLado, x, y); });
      borrar(g.brilho, g.meio, 1 / 340, 0); borrar(g.meio, g.brilho, 0, 1 / 340);
      borrar(g.brilho, g.longe, 1 / 110, 0); borrar(g.longe, g.longe2, 0, 1 / 110);
      ligar(0, g.mapa.t);
    }
    limpar(null, tela.width);
    if (c.claro) { gl.disable(gl.DEPTH_TEST); folha(g.chao, null); }
    gl.enable(gl.DEPTH_TEST);
    desenhar(camera, 0);
    if (!c.claro) {
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      folha(g.juntar, null, u => { ligar(0, g.brilho.t); ligar(1, g.longe2.t); gl.uniform1i(u.uPerto, 0); gl.uniform1i(u.uLonge, 1); gl.uniform1f(u.uForca, 1.15); });
    }
  }

  const visivel = () => tela.isConnected && !document.hidden && tela.offsetParent;
  function passo(agora) {
    quadro = 0;
    // A tela inicial é montada antes de entrar na página: espera um pouco por ela.
    if (!visivel()) { if (++espera < 90) quadro = requestAnimationFrame(passo); return; }
    espera = 0;
    if (agora - antes >= 30) {
      const dt = min(.1, (agora - antes) / 1000);
      antes = agora;
      if (!parado.matches) { tempo += dt; for (const i of [0, 1]) olhar[i] += (alvo[i] - olhar[i]) * min(1, dt * 3); }
      pintar();
      if (parado.matches || document.body.classList.contains('sem-foco')) return;
    }
    quadro = requestAnimationFrame(passo);
  }
  const acordar = () => { espera = 0; quadro ||= requestAnimationFrame(passo); };

  try { montar(); } catch (e) { console.error(e); return null; }
  addEventListener('focus', acordar);
  document.addEventListener('visibilitychange', acordar);
  addEventListener('pointermove', e => { alvo = [e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1]; }, { passive: true });
  new MutationObserver(acordar).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
  parado.addEventListener('change', acordar);
  // A placa de vídeo reiniciou ou o computador voltou da suspensão: monta tudo de novo.
  tela.addEventListener('webglcontextlost', e => { e.preventDefault(); g = null; });
  tela.addEventListener('webglcontextrestored', () => { try { montar(); acordar(); } catch (e) { console.error(e); } });
  return { el, acordar };
}
