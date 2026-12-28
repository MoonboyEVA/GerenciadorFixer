import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const reg = (...a) => new Promise(ok => execFile(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), a, { windowsHide: true }, (e, s) => ok(e ? null : s)));

/** Abrir junto com o Windows, só para este usuário. */
export function criarInicio(nome = 'FernandoCell', exe = fileURLToPath(new URL('../FernandoCell.exe', import.meta.url))) {
  return {
    async estado() { return { disponivel: existsSync(exe), ligado: (await reg('query', RUN, '/v', nome)) !== null }; },
    mudar: ligado => ligado ? reg('add', RUN, '/v', nome, '/t', 'REG_SZ', '/d', `"${exe}"`, '/f') : reg('delete', RUN, '/v', nome, '/f'),
  };
}
