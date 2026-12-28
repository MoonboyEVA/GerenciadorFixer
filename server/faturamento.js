/** Quanto entrou: tickets recebidos, somados por hora, dia ou mês. As contas usam o horário deste computador. */
const DIA = 864e5;
const inicioDe = {
  hora: ms => new Date(ms).setMinutes(0, 0, 0),
  dia: ms => new Date(ms).setHours(0, 0, 0, 0),
  mes: ms => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); },
};
function seguinte(ms, por) {
  const d = new Date(ms);
  if (por === 'hora') return ms + 36e5;
  return por === 'dia' ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() : new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
}

/** anterior: quando começou o período de antes. Se o período pedido ainda está correndo, compara só até o mesmo ponto. */
export function calcularFaturamento(db, { de, ate, anterior = null, ordem = 'recentes', limite = 100, agora = Date.now() }) {
  const dias = Math.round((ate - de) / DIA), por = dias <= 1 ? 'hora' : dias <= 62 ? 'dia' : 'mes';
  const soma = db.prepare('SELECT coalesce(sum(valor), 0) total, count(*) n FROM tickets WHERE pago_em >= ? AND pago_em < ?');
  const grupos = new Map(), linhas = db.prepare('SELECT pago_em, valor FROM tickets WHERE pago_em >= ? AND pago_em < ?').all(de, ate);
  let inicio = de, fim = ate;
  if (por === 'hora') {
    // O dia inteiro teria mais buracos do que barras: mostra o horário comercial, esticado se algo entrou fora dele.
    const horas = linhas.map(l => new Date(l.pago_em).getHours());
    inicio = new Date(de).setHours(Math.min(8, ...horas), 0, 0, 0);
    fim = new Date(de).setHours(Math.max(18, ...horas) + 1, 0, 0, 0);
  }
  for (let t = inicioDe[por](inicio); t < fim; t = seguinte(t, por)) grupos.set(t, { inicio: t, total: 0, n: 0 });
  for (const l of linhas) {
    const g = grupos.get(inicioDe[por](l.pago_em));
    if (g) { g.total += l.valor ?? 0; g.n++; }
  }
  const correndo = agora >= de && agora < ate;
  const entradas = db.prepare(`SELECT id, nome, modelo, valor, pago_em FROM tickets WHERE pago_em >= ? AND pago_em < ? ORDER BY ${ordem === 'maior' ? 'valor DESC, ' : ''}pago_em DESC, id DESC LIMIT ?`).all(de, ate, limite + 1);
  const receber = db.prepare(`SELECT count(*) n, coalesce(sum(valor), 0) total FROM tickets WHERE pago_em IS NULL AND valor > 0 AND status IN (SELECT value FROM json_each(?))`);
  return {
    ...soma.get(de, ate), por, grupos: [...grupos.values()],
    anterior: anterior == null ? null : { ...soma.get(anterior, correndo ? Math.min(de, anterior + agora - de) : de), parcial: correndo },
    entradas: entradas.slice(0, limite), mais: entradas.length > limite,
    prontos: receber.get('["pronto","entregue"]'), abertos: receber.get('["fila","conserto"]'),
    semValor: db.prepare("SELECT count(*) n FROM tickets WHERE status = 'entregue' AND valor IS NULL").get().n,
  };
}
