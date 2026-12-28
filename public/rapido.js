// Entende "amanhã 14h Ana troca de tela iPhone 13 11 98888-7777". Sem depender da tela, para poder ser testado.
const DIAS = { dom: 0, seg: 1, ter: 2, qua: 3, qui: 4, sex: 5, sab: 6 };
const SERVICOS = /(?<![\p{L}\d])((?:troca|trocar|conserto|problema|defeito)(?:\s+(?:de|da|do|na|no))?\s+)?(tela|bateria|conector(?:\s+(?:de|da)\s+(?:carga|bateria))?|c[âa]mera|tampa(?:\s+traseira)?|microfone|alto[- ]falante|som|bot[ãa]o|bot[õo]es|placa|pel[íi]cula|or[çc]amento|sistema|software|formata[çc][ãa]o|n[ãa]o\s+liga|n[ãa]o\s+carrega|retirada|retirar)(?![\p{L}\d])/iu;
const MARCAS = /(?<![\p{L}\d])(iphone|ipad|galaxy|samsung|moto|motorola|redmi|xiaomi|poco|realme|asus|zenfone|infinix|tecno|lg|nokia|tablet|notebook)(?![\p{L}])(?:\s+(?:galaxy|moto|redmi|poco|note|edge|razr|pro|max|plus|mini|ultra|lite|air|play|power|fusion|neo|se|fe|x[rs]?|[a-z]?\d{1,3}[a-z]{0,2}|\d{1,2}g|\d{2,4}\s?gb))*/iu;

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Data e hora digitadas de qualquer jeito comum. Devolve milissegundos, ou null se sobrar algo que não deu para entender. */
export function lerDataHora(texto, { agora = new Date(), hora = [18, 0] } = {}) {
  let t = String(texto ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!t) return null;
  const daqui = /^(?:em|daqui(?: a)?) (\d{1,3}|uma?|duas|dois) ?(min(?:uto)?s?|h(?:oras?)?|dias?|semanas?|m[êe]s(?:es)?)(?: (?:[àa]s? )?(.+))?$/.exec(t);
  if (daqui) {
    const n = { um: 1, uma: 1, dois: 2, duas: 2 }[daqui[1]] ?? Number(daqui[1]), u = daqui[2], d = new Date(agora);
    if (/^(min|h)/.test(u)) { if (daqui[3]) return null; d.setMinutes(d.getMinutes() + n * (u[0] === 'h' ? 60 : 1), 0, 0); return d.getTime(); }
    if (u[0] === 'm') d.setMonth(d.getMonth() + n); else d.setDate(d.getDate() + n * (u[0] === 's' ? 7 : 1));
    t = `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()} ${daqui[3] ?? ''}`.trim();
  }
  t = t.replace(/^(\d{1,2})[-.](\d{1,2})(?:[-.](\d{4}|\d{2}))?(?!\d)/, (_, d, m, a) => `${d}/${m}${a ? '/' + a : ''}`)
    .replace(/^(\d{1,2})(?: de)? ([a-zç]{3,9})(?: de)?(?: (\d{4}))?(?![a-zç])/, (tudo, d, m, a) => { const i = /^(janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|...)$/.test(m) ? MESES.indexOf(m.slice(0, 3)) : -1; return i < 0 ? tudo : `${d}/${i + 1}${a ? '/' + a : ''}`; });
  // Só números: 3012, 301226, 30122026, com ou sem 1800 depois. Se não for dia e mês, 1430 é hora.
  const n = /^(\d{2})(\d{2})(\d{4}|\d{2})?(?: (\d{1,2}:?\d{2}|\d{1,2}))?$/.exec(t);
  if (n) t = Number(n[2]) >= 1 && Number(n[2]) <= 12 && Number(n[1]) >= 1 && Number(n[1]) <= 31 ? `${n[1]}/${n[2]}${n[3] ? '/' + n[3] : ''} ${n[4] ?? ''}`.trim() : n[3] || n[4] ? t : `${n[1]}:${n[2]}`;
  t = t.replace(/(^| )(?:[àa]s? )?(\d{1,2})(\d{2})$/, (tudo, e, a, b) => /\d\/\d{1,2}|[a-z]/.test(t.slice(0, -4)) ? `${e}${a}:${b}` : tudo) // "30/12 1800"
    .replace(/(?<=[\p{L}\d]) (?:[àa]s? )?(\d{1,2})$/u, ' $1h'); // "sexta 14", "30/12 às 18"
  const r = interpretar(t, agora);
  if (r.nome || r.telefone || r.modelo || r.servico || (!r.dia && !r.hora)) return null;
  if (r.inicio) return r.inicio;
  const d = new Date(r.dia);
  d.setHours(...hora, 0, 0);
  // "hoje" depois do horário padrão: a próxima hora cheia.
  if (d < agora && d.toDateString() === agora.toDateString()) d.setTime(new Date(agora).setMinutes(60, 0, 0));
  return d.getTime();
}

export function interpretar(frase, agora = new Date()) {
  let t = ` ${frase} `;
  const tirar = (re, fn) => { const m = re.exec(t); if (m && fn(m) !== false) t = t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length); };
  const r = { nome: '', telefone: '', modelo: '', servico: '', dia: null, hora: null, inicio: null };
  const dia = n => { const d = new Date(agora); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };

  tirar(/(?<!\d)(?:\+?55[\s-]?)?\(?[1-9]\d\)?[\s-]?9?\d{4}[\s-]?\d{4}(?!\d)/, m => { r.telefone = m[0].trim(); });
  tirar(/(?<!\d)(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?!\d)/, m => {
    const ano = m[3] ? Number(m[3]) + (m[3].length === 2 ? 2000 : 0) : agora.getFullYear();
    const d = new Date(ano, m[2] - 1, m[1]);
    if (d.getMonth() !== m[2] - 1 || d.getDate() !== Number(m[1])) return false;
    if (!m[3] && d < dia(0)) d.setFullYear(ano + 1);
    r.dia = d;
  });
  const palavra = (re, n) => { if (!r.dia) tirar(re, () => { r.dia = dia(n); }); };
  palavra(/(?<!\p{L})depois\s+de\s+amanh[ãa](?!\p{L})/iu, 2);
  palavra(/(?<!\p{L})amanh[ãa](?!\p{L})/iu, 1);
  palavra(/(?<!\p{L})hoje(?!\p{L})/iu, 0);
  if (!r.dia) tirar(/(?<!\p{L})(?:na\s+|no\s+)?(?:pr[óo]xim[ao]\s+)?(domingo|dom|segunda|seg|ter[çc]a|ter|quarta|qua|quinta|qui|sexta|sex|s[áa]bado|s[áa]b)(?:[- ]feira)?(?!\p{L})/iu, m => {
    const alvo = DIAS[m[1].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().slice(0, 3)];
    r.dia = dia((alvo - agora.getDay() + 7) % 7 || 7);
  });
  if (!r.dia) tirar(/(?<!\p{L})dia\s+(\d{1,2})(?!\d)/iu, m => {
    const d = new Date(agora.getFullYear(), agora.getMonth(), m[1]);
    if (d < dia(0)) d.setMonth(d.getMonth() + 1);
    if (d.getDate() !== Number(m[1])) return false;
    r.dia = d;
  });
  tirar(/(?<![\p{L}\d])(?:[àa]s?\s+)?(?:(\d{1,2})\s?(?:h|hs|horas?|:)(?:\s?(\d{2}))?(?:h|min)?|(meio[- ]dia))(?![\p{L}\d])/iu, m => {
    const h = m[3] ? 12 : Number(m[1]), min = Number(m[2] ?? 0);
    if (h > 23 || min > 59) return false;
    r.hora = [h, min];
  });
  tirar(SERVICOS, m => { const s = m[0].trim().replace(/\s+/g, ' '); r.servico = s[0].toUpperCase() + s.slice(1); });
  tirar(MARCAS, m => { r.modelo = m[0].trim().replace(/\s+/g, ' '); });
  r.nome = t.replace(/[,;]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:com|para|pra|o|a|do|da|[-–])\s+/i, '').replace(/\s+(?:com|para|pra|no|na|do|da|de|[-–])$/i, '');
  if (r.hora) {
    const d = new Date(r.dia ?? dia(0));
    d.setHours(...r.hora);
    // Só a hora, e ela já passou: é amanhã.
    if (!r.dia && d < agora) d.setDate(d.getDate() + 1);
    r.inicio = d.getTime();
  }
  return r;
}
