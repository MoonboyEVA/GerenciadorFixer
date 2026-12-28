import { homedir } from 'node:os';
import { join } from 'node:path';

// Fora do OneDrive de propósito: aqui ficam CPFs e a sessão do WhatsApp.
export const PASTA = process.env.FERNANDO_DADOS
  || join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'FernandoCell');
export const PORTA = Number(process.env.FERNANDO_PORTA) || 4827;
