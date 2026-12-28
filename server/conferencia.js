import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { gravarConfig, lerConfig } from './banco.js';

const TABELAS = ['tickets', 'agendamentos', 'anexos', 'envios', 'promocoes', 'contatos'];
const contar = db => TABELAS.map(t => db.prepare(`SELECT count(*) n FROM ${t}`).get().n).join();

/**
 * Prova que tudo está no disco: integridade do banco, uma cópia nova lida de volta com a mesma
 * quantidade de registros, e a gravação final. Devolve { ok, motivo, em, sem_arquivo }.
 */
export function conferirDados({ db, pasta }) {
  const r = { ok: false, motivo: '', em: Date.now(), sem_arquivo: 0 };
  const pastaCopias = join(pasta, 'copias'), nova = join(pastaCopias, 'ultima.parcial'), pronta = join(pastaCopias, 'ultima.db');
  try {
    const saude = db.prepare('PRAGMA quick_check(1)').get();
    if (Object.values(saude)[0] !== 'ok') throw new Error('O banco de dados tem um defeito. Não apague a pasta de cópias.');
    // Foto apagada por fora não impede o desligamento, mas fica registrada.
    for (const a of db.prepare('SELECT ticket_id, arquivo FROM anexos').all()) if (!existsSync(join(pasta, 'anexos', String(a.ticket_id), a.arquivo))) r.sem_arquivo++;
    mkdirSync(pastaCopias, { recursive: true });
    rmSync(nova, { force: true });
    db.prepare('VACUUM INTO ?').run(nova);
    const copia = new DatabaseSync(nova, { readOnly: true });
    try { if (contar(copia) !== contar(db)) throw new Error('A cópia de segurança não ficou igual aos dados.'); } finally { copia.close(); }
    renameSync(nova, pronta);
    r.ok = true;
    gravarConfig(db, 'conferencia', r);
    if (db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy) throw new Error('A gravação final não terminou.');
  } catch (e) {
    r.ok = false;
    // Erro do sistema vai para o registro; na tela, só o que a pessoa consegue entender.
    r.motivo = e.code === 'ENOSPC' || /disk is full/i.test(e.message) ? 'O disco está cheio.' : e.code ? 'Não deu para gravar a cópia de segurança.' : e.message;
    if (e.code) console.error(e);
    try { gravarConfig(db, 'conferencia', r); } catch {}
  }
  return r;
}
export const ultimaConferencia = db => lerConfig(db, 'conferencia') ?? null;
