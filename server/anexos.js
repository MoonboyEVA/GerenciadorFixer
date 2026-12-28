import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Erro } from './erro.js';

const LIMITE = 500 * 1024 * 1024;

/** O tipo vem do conteúdo do arquivo, não do nome nem do que o navegador diz. */
function reconhecer(b) {
  if (b[0] === 0xff && b[1] === 0xd8) return { tipo: 'foto', mime: 'image/jpeg', ext: 'jpg' };
  if (b.toString('latin1', 4, 8) === 'ftyp' && !/^(hei|hev|mif|msf|avi)/.test(b.toString('latin1', 8, 12))) return { tipo: 'video', mime: 'video/mp4', ext: 'mp4' };
  if (b.readUInt32BE(0) === 0x1a45dfa3) return { tipo: 'video', mime: 'video/webm', ext: 'webm' };
  return null;
}

/** Fotos e vídeos do aparelho, guardados em arquivos fora do banco para ele continuar pequeno. */
export function criarAnexos({ db, pasta }) {
  const COLUNAS = 'id, ticket_id, tipo, tamanho, situacao, criado_em, mini IS NOT NULL AS tem_mini';
  const listar = db.prepare(`SELECT ${COLUNAS} FROM anexos WHERE ticket_id = ? ORDER BY id`);
  const obter = id => db.prepare('SELECT * FROM anexos WHERE id = ?').get(id) ?? (() => { throw new Erro(404, 'Arquivo não encontrado'); })();
  const doTicket = id => join(pasta, String(id));
  const caminho = a => join(doTicket(a.ticket_id), a.arquivo);

  return {
    listar: id => listar.all(id),
    obter,
    async receber(req, ticket) {
      if (req.headers['content-type'] !== 'application/octet-stream') throw new Erro(415, 'Formato inválido');
      if (Number(req.headers['content-length']) > LIMITE) throw new Erro(413, 'O arquivo passa de 500 MB. Grave um vídeo mais curto.');
      await mkdir(doTicket(ticket.id), { recursive: true });
      const nome = randomBytes(12).toString('hex'), parcial = join(doTicket(ticket.id), nome + '.parcial');
      try {
        let total = 0;
        await pipeline(req, new Transform({
          transform(p, _, ok) { ok((total += p.length) > LIMITE ? new Erro(413, 'O arquivo passa de 500 MB. Grave um vídeo mais curto.') : null, p); },
        }), createWriteStream(parcial));
        const f = await open(parcial), cabeca = Buffer.alloc(16);
        await f.read(cabeca, 0, 16, 0).finally(() => f.close());
        const t = reconhecer(cabeca) ?? (() => { throw new Erro(400, 'Este tipo de arquivo não é aceito. Use fotos ou vídeos MP4, MOV ou WebM.'); })();
        const arquivo = `${nome}.${t.ext}`;
        await rename(parcial, join(doTicket(ticket.id), arquivo));
        const { lastInsertRowid } = db.prepare('INSERT INTO anexos (ticket_id, arquivo, tipo, mime, tamanho, situacao, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(ticket.id, arquivo, t.tipo, t.mime, total, ticket.status, Date.now());
        return db.prepare(`SELECT ${COLUNAS} FROM anexos WHERE id = ?`).get(lastInsertRowid);
      } catch (e) {
        await rm(parcial, { force: true });
        if (e.code === 'ENOSPC') throw new Erro(507, 'Não há espaço no disco para este arquivo');
        throw e;
      }
    },
    miniatura(id, jpeg) { obter(id); db.prepare('UPDATE anexos SET mini = ? WHERE id = ?').run(jpeg, id); },
    async entregar(req, res, id, baixar) {
      const a = obter(id), arq = caminho(a);
      const { size } = await stat(arq).catch(() => { throw new Erro(404, 'O arquivo não está mais no computador'); });
      const h = { 'Content-Type': a.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
      if (baixar) h['Content-Disposition'] = `attachment; filename="ticket-${a.ticket_id}-${a.tipo}-${a.id}.${a.arquivo.split('.')[1]}"`;
      // O vídeo é lido aos pedaços, então dá para pular sem carregar tudo.
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
      let de = 0, ate = size - 1;
      if (m && (m[1] || m[2])) {
        if (m[1]) { de = Number(m[1]); if (m[2]) ate = Math.min(ate, Number(m[2])); } else de = Math.max(0, size - Number(m[2]));
        if (de > ate) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return void res.end(); }
        h['Content-Range'] = `bytes ${de}-${ate}/${size}`;
      }
      res.writeHead(h['Content-Range'] ? 206 : 200, { ...h, 'Content-Length': ate - de + 1 });
      // Fechar o vídeo no meio interrompe a leitura; não é erro.
      await pipeline(createReadStream(arq, { start: de, end: ate }), res).catch(e => { if (e.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw e; });
    },
    async apagar(id) {
      const a = obter(id);
      await rm(caminho(a), { force: true });
      db.prepare('DELETE FROM anexos WHERE id = ?').run(id);
    },
    apagarTicket: id => rm(doTicket(id), { recursive: true, force: true }),
  };
}
