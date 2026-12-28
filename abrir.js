// Liga o programa em segundo plano (se ainda não estiver ligado) e abre a janela.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PASTA, PORTA } from './server/caminhos.js';

const url = `http://127.0.0.1:${PORTA}/`;
const ligado = async () => {
  try { return (await (await fetch(url + 'api/ping', { signal: AbortSignal.timeout(1500) })).json()).app === 'fernando-cell'; }
  catch { return false; }
};

if (!await ligado()) {
  const servidor = fileURLToPath(new URL('./server/index.js', import.meta.url));
  spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--max-old-space-size=256', servidor],
    { detached: true, windowsHide: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 300 && !await ligado(); i++) await new Promise(r => setTimeout(r, 60));
}

const navegador = [
  [process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'],
  [process.env.ProgramFiles, 'Microsoft/Edge/Application/msedge.exe'],
  [process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'],
  [process.env['ProgramFiles(x86)'], 'Google/Chrome/Application/chrome.exe'],
  [process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'],
].filter(([p]) => p).map(p => join(...p)).find(existsSync);

if (!navegador) {
  console.error('Instale o Microsoft Edge ou o Google Chrome para abrir o app.');
  process.exitCode = 1;
} else {
  spawn(navegador, [
    `--app=${url}`, `--user-data-dir=${join(PASTA, 'janela')}`, '--window-size=1280,800',
    '--autoplay-policy=no-user-gesture-required', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking',
    // Partes do navegador que o app não usa. Medido: a janela cai de uns 227 MB para uns 112 MB.
    '--disable-component-extensions-with-background-pages', '--disable-component-update', '--disable-breakpad', '--disable-default-apps',
    '--disable-features=SpareRendererForSitePerProcess,msEdgeSidebarV2,msHubApps,msEntityExtraction,Translate,OptimizationHints,MediaRouter',
  ], { detached: true, stdio: 'ignore' }).unref();
}
