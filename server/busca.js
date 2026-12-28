import { limpar } from './regras.js';
/** Cada palavra digitada precisa aparecer na coluna busca, em qualquer ordem. */
export function procurar(q, onde, valores) {
  for (const p of limpar(q).trim().split(/\s+/).filter(Boolean).slice(0, 8)) { onde.push("busca LIKE ? ESCAPE '\\'"); valores.push(`%${p.replace(/[\\%_]/g, '\\$&')}%`); }
}
export function transacao(db, fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
