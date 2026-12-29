/** Cópia extra em um pendrive ou outro disco: se o computador quebrar, a loja não perde nada. */
import { randomUUID } from 'node:crypto';
import { access, copyFile, mkdir, readdir, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gravarConfig, lerConfig } from './banco.js';
import { Erro } from './erro.js';

const PASTA_LA = 'Fernando Cell - copia', MARCA = 'nao-apague.json';
const DO_SISTEMA = (process.env.SystemDrive ?? 'C:')[0].toUpperCase();
const DISCOS = [...'ABDEFGHIJKLMNOPQRSTUVWXYZC'].filter(l => l !== DO_SISTEMA).map(l => l + ':\\');
/** Unidade de rede desligada demora a responder: não espera por ela. */
const responde = p => Promise.race([p.then(() => true, () => false), new Promise(ok => setTimeout(ok, 1500, false).unref())]);
const diaDe = ms => { const d = new Date(ms), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };

export function criarCopia({ db, pasta, aoMudar = () => {}, registrar = console.error, discos = DISCOS }) {
  let andando = null;
  const config = () => lerConfig(db, 'copia_extra') ?? null;
  const presentes = async () => (await Promise.all(discos.map(async d => await responde(access(d)) && d))).filter(Boolean);

  /** A letra do pendrive muda, e outro pendrive não pode receber dados de clientes: vale a marca deixada nele. */
  async function achar(id) {
    for (const d of await presentes()) try { if (JSON.parse(await readFile(join(d, PASTA_LA, MARCA), 'utf8')).id === id) return join(d, PASTA_LA); } catch {}
    return null;
  }
  /** Escreve com outro nome e só troca no fim: tirar o pendrive no meio não estraga a cópia anterior. */
  async function levar(de, para) {
    await copyFile(de, para + '.parcial');
    if ((await stat(para + '.parcial')).size !== (await stat(de)).size) throw new Error('A cópia ficou incompleta');
    await rm(para, { force: true });
    await rename(para + '.parcial', para);
  }
  async function copiar() {
    const c = config(), la = c && await achar(c.id);
    if (!la) return false;
    const local = join(pasta, 'copias', 'para-o-pendrive.db'), agora = Date.now();
    try {
      await mkdir(join(pasta, 'copias'), { recursive: true });
      await rm(local, { force: true });
      db.prepare('VACUUM INTO ?').run(local);
      await levar(local, join(la, `dados-${diaDe(agora)}.db`));
      for (const a of db.prepare('SELECT ticket_id, arquivo, tamanho FROM anexos').all()) {
        const de = join(pasta, 'anexos', String(a.ticket_id), a.arquivo), para = join(la, 'anexos', String(a.ticket_id), a.arquivo);
        if ((await stat(para).catch(() => null))?.size === a.tamanho || !await responde(access(de))) continue;
        await mkdir(join(la, 'anexos', String(a.ticket_id)), { recursive: true });
        await levar(de, para);
      }
      const velhas = (await readdir(la)).filter(n => /^dados-\d{4}-\d\d-\d\d\.db$/.test(n)).sort().slice(0, -7);
      for (const n of velhas) await rm(join(la, n), { force: true });
      if (config()?.id === c.id) gravarConfig(db, 'copia_extra', { ...c, em: agora, erro: '' });
      return true;
    } catch (e) {
      registrar(e);
      if (config()?.id === c.id) gravarConfig(db, 'copia_extra', { ...c, erro: e.code === 'ENOSPC' ? 'O pendrive está cheio.' : 'Não consegui gravar no pendrive.' });
      return false;
    } finally { await rm(local, { force: true }).catch(() => {}); aoMudar(); }
  }
  const fazer = () => andando ??= copiar().finally(() => { andando = null; });

  return {
    fazer,
    async estado() { const c = config(); return { ligada: !!c, em: c?.em ?? null, erro: c?.erro ?? '', andando: !!andando, presente: !!c && !!await achar(c.id) }; },
    /** Dias sem cópia, quando passa de uma semana. */
    atraso() { const c = config(), d = c && Math.floor((Date.now() - (c.em ?? c.desde)) / 864e5); return d >= 7 ? d : 0; },
    async discos() { return Promise.all((await presentes()).map(async d => { const s = await statfs(d).catch(() => null); return { disco: d, livre: s ? s.bavail * s.bsize : null }; })); },
    async ligar(disco) {
      if (!(await presentes()).includes(disco)) throw new Erro(400, 'Este pendrive não está mais conectado');
      const la = join(disco, PASTA_LA);
      let id = randomUUID();
      try {
        await mkdir(la, { recursive: true });
        try { id = JSON.parse(await readFile(join(la, MARCA), 'utf8')).id || id; } catch {}
        await writeFile(join(la, MARCA), JSON.stringify({ id }));
      } catch (e) { registrar(e); throw new Erro(400, 'Não consegui gravar neste pendrive'); }
      gravarConfig(db, 'copia_extra', { id, desde: Date.now(), em: null, erro: '' });
      if (!await fazer()) throw new Erro(500, config()?.erro || 'Não consegui gravar neste pendrive');
    },
    desligar() { db.prepare("DELETE FROM config WHERE chave = 'copia_extra'").run(); },
    /** De hora em hora: uma cópia por dia, assim que o pendrive estiver conectado. */
    async cuidar() { const c = config(); if (c && diaDe(c.em ?? 0) !== diaDe(Date.now())) await fazer(); },
  };
}
