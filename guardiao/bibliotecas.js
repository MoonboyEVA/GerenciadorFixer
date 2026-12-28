// Instala as bibliotecas e prova que funcionam. Se já estão certas, não mexe em nada.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('..', import.meta.url)), ler = f => JSON.parse(readFileSync(join(raiz, f), 'utf8'));
const npm = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');

function certas() {
  try {
    for (const [pasta, p] of Object.entries(ler('package-lock.json').packages)) if (pasta && !p.optional && !p.peer && !p.dev && ler(join(pasta, 'package.json')).version !== p.version) return false;
  } catch { return false; }
  const teste = "const b = await import('baileys'), q = await import('qrcode'); process.exit(typeof b.makeWASocket === 'function' && typeof b.useSqliteAuthState === 'function' && q.default.toDataURL ? 0 : 1)";
  return spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', teste], { cwd: raiz, stdio: 'ignore' }).status === 0;
}

let ok = certas();
for (let i = 0; !ok && i < 4; i++) {
  if (i) {
    console.log(' Algum arquivo estava em uso (OneDrive ou antivirus). Tentando de novo...');
    await new Promise(r => setTimeout(r, 4000));
  }
  // "ci" apaga e refaz a pasta; se algo a trava, "install" completa o que falta sem apagar.
  spawnSync(process.execPath, [npm, i % 2 ? 'install' : 'ci', '--no-save', '--omit=optional', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=silent'], { cwd: raiz, stdio: 'inherit' });
  ok = certas();
}
process.exit(ok ? 0 : 1);
