// Roda separado do app: prova que uma versão baixada funciona antes de ela ser usada.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const raiz = process.argv[2];
const carregar = n => { const p = join(raiz, 'node_modules', n); return import(pathToFileURL(join(p, JSON.parse(readFileSync(join(p, 'package.json'))).main)).href); };
const temp = mkdtempSync(join(tmpdir(), 'fc-teste-'));
const nada = () => {}, log = { level: 'silent', trace: nada, debug: nada, info: nada, warn: nada, error: nada, fatal: nada, child: () => log };
let auth, codigo = 1;
try {
  const { makeWASocket, useSqliteAuthState } = await carregar('baileys'), { default: QR } = await carregar('qrcode');
  auth = await useSqliteAuthState({ dbPath: join(temp, 'a.db'), driver: 'node:sqlite' });
  const s = makeWASocket({ auth: auth.state, logger: log, browser: ['Fernando Cell', 'Desktop', '1.0.0'] });
  const qr = await new Promise((ok, falha) => {
    setTimeout(() => falha(new Error('O WhatsApp não respondeu com a versão nova')), 60_000);
    s.ev.on('connection.update', u => { if (u.qr) ok(u.qr); if (u.connection === 'close') falha(u.lastDisconnect?.error ?? new Error('Conexão fechada')); });
  });
  if (!(await QR.toDataURL(qr)).startsWith('data:image')) throw new Error('QR inválido');
  try { s.end(undefined); } catch {}
  codigo = 0;
} catch (e) { console.error(e.message); }
try { auth?.close(); } catch {}
try { rmSync(temp, { recursive: true, force: true, maxRetries: 3 }); } catch {}
process.exit(codigo);
