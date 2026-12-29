import { enableCompileCache } from 'node:module';
import { appendFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { abrirBanco, copiaDiaria } from './banco.js';
import { importarSmb } from './smb.js';
import { criarContatos } from './contatos.js';
import { criarWhatsApp } from './whatsapp.js';
import { criarFila } from './fila.js';
import { criarAnexos } from './anexos.js';
import { criarApp, criarEventos, somAlarme, somMensagem } from './app.js';
import { criarConversas } from './conversas.js';
import { criarAlarmes } from './alarmes.js';
import { conferirDados } from './conferencia.js';
import { criarCopia } from './copia.js';
import { criarInicio } from './inicio.js';
import { criarModulos } from './modulos.js';
import { PASTA, PORTA } from './caminhos.js';
import { createInterface } from 'node:readline';

mkdirSync(PASTA, { recursive: true });
enableCompileCache(join(PASTA, 'cache')); // a biblioteca do WhatsApp carrega mais rápido da segunda vez em diante

if (process.argv.includes('--redefinir-codigo')) {
  abrirBanco(PASTA).prepare("DELETE FROM config WHERE chave = 'pin'").run();
  console.log('Pronto. Abra o app e crie um codigo novo.');
  process.exit();
}

const LOG = join(PASTA, 'erros.log');
const registrar = e => {
  const linha = `${new Date().toISOString()} ${e?.stack ?? e}\n`;
  try {
    let grande = false;
    try { grande = statSync(LOG).size > 500_000; } catch {}
    (grande ? writeFileSync : appendFileSync)(LOG, linha);
  } catch {}
};
console.error = registrar;
process.on('unhandledRejection', registrar);
// Depois de um erro inesperado o programa não é mais confiável: sai, e o guardião liga de novo em segundos.
process.on('uncaughtException', e => { registrar(e); process.exit(1); });

const eventos = criarEventos();
const db = abrirBanco(PASTA);
const contatos = criarContatos(db);
let fila;
const modulos = criarModulos({ db, pasta: PASTA, registrar, aoMudar: () => eventos.avisar('manutencao') });
const wa = criarWhatsApp({
  carregar: modulos.carregar,
  pasta: PASTA,
  contatos,
  buscarTexto: id => db.prepare('SELECT texto FROM envios WHERE wa_id = ?').get(id)?.texto,
  aoMudar: () => eventos.avisar('wa'),
  aoStatus: (id, codigo) => fila.confirmar(id, codigo),
  aoReceber: m => conversas.receber(m),
});
const conversas = criarConversas({
  db, contatos, wa, aoMudar: () => eventos.avisar('conversas'), aoAvisarFora: async (titulo, texto) => guardiao.dizer('RECADO', titulo, texto, await somMensagem() ?? ''),
});

const guardiao = {
  presente: process.env.FERNANDO_GUARDIAO === '1',
  dizer(comando, ...textos) { if (this.presente) process.stdout.write([comando, ...textos.map(t => Buffer.from(t).toString('base64'))].join('\t') + '\n'); },
  encerrar() { setTimeout(() => this.dizer('ENCERRAR'), 150); },
};
process.stdout.on('error', () => {});

const alarmes = criarAlarmes({
  db, aoTocar: () => eventos.avisar('alarme'), aoParar: () => guardiao.dizer('ALARME_FIM'),
  aoTocarFora: async (titulo, texto) => guardiao.dizer('ALARME', titulo, texto, await somAlarme() ?? ''),
});

const copia = criarCopia({ db, pasta: PASTA, registrar, aoMudar: () => eventos.avisar('manutencao') });
const servidor = criarApp({
  copia,
  pasta: PASTA,
  db, contatos, wa, eventos, alarmes, modulos, guardiao, conversas,
  inicio: criarInicio(process.env.FERNANDO_DADOS ? 'FernandoCellTeste' : 'FernandoCell'),
  anexos: criarAnexos({ db, pasta: join(PASTA, 'anexos') }),
  fila: { processar: () => fila.processar(), pendentes: () => fila.pendentes(), cancelar: () => fila.cancelar() },
});

servidor.on('error', e => { registrar(e); process.exit(1); });
servidor.listen(PORTA, '127.0.0.1', () => {
  // Só depois de garantir a porta: uma segunda cópia do app não pode mexer na fila da primeira.
  fila = criarFila({ db, wa, aoMudar: () => eventos.avisar('envios') });
  modulos.iniciou();
  guardiao.dizer('PRONTO');
  // Se algo não confere, nada entra e o erro fica registrado; na próxima abertura ele tenta de novo.
  try { if (importarSmb(db, PASTA)) eventos.avisar('estoque'); } catch (e) { registrar(e); }
  // Primeiro a janela aparece; o trabalho pesado vem depois.
  setTimeout(() => {
    if (saindo) return;
    cuidar();
    wa.iniciar().catch(registrar);
    alarmes.iniciar();
  }, 2000);
  setInterval(cuidar, 36e5);
});

/** De hora em hora: a cópia do dia, mesmo que o computador fique semanas ligado, e a verificação de versões quando vence. */
function cuidar() {
  try { copiaDiaria(db, PASTA); } catch (e) { registrar(e); }
  copia.cuidar().catch(registrar);
  if (modulos.devida()) modulos.verificar().catch(registrar);
}

// Sem o guardião não há quem mostre alarmes de fora: janela fechada = programa encerrado.
if (!guardiao.presente) {
  let vazioDesde = Date.now() + 60_000;
  setInterval(() => {
    if (eventos.janelas() || (fila?.pendentes() && wa.conectado())) vazioDesde = Date.now();
    else if (Date.now() - vazioDesde > 30_000) sair();
  }, 5000);
}

let saindo = false;
const dormir = ms => new Promise(r => setTimeout(r, ms));
/** Termina o que está no meio, confere tudo no disco e só então fecha. */
async function sair(fecharJanela = false) {
  if (saindo) return;
  saindo = true;
  let r;
  try {
    if (eventos.janelas()) await dormir(500); // o rascunho do que está sendo digitado ainda pode estar a caminho
    const [terminou] = await Promise.all([servidor.pausar(), fila?.terminar()]);
    wa.encerrar();
    alarmes.encerrar();
    conversas.encerrar();
    modulos.encerrou();
    r = conferirDados({ db, pasta: PASTA });
    if (r.ok && !terminou) { r.ok = false; r.motivo = 'Um arquivo ainda estava sendo guardado.'; }
    if (!r.ok) registrar(new Error('Conferência: ' + r.motivo));
    if (fecharJanela && r.ok) { eventos.avisar('encerrado'); await dormir(250); }
    try { db.exec('PRAGMA optimize'); db.close(); } catch {}
  } catch (e) { registrar(e); r = { ok: false, motivo: e.message }; }
  if (!guardiao.presente) process.exit();
  process.stdout.write(`SALVO\t${r.ok ? 'ok' : 'erro'}\t${Buffer.from(r.motivo).toString('base64')}\n`, () => process.exit());
}
process.on('SIGINT', () => sair());

if (guardiao.presente) {
  const comandos = { SALVAR: () => sair(), SALVAR_E_FECHAR: () => sair(true), ENTENDI: () => alarmes.entendi(), ADIAR: () => alarmes.adiar(), CONVERSA: () => conversas.pedirAbertura() };
  createInterface({ input: process.stdin }).on('line', l => comandos[l.trim()]?.()).on('close', () => sair()); // guardião fechado à força: salva e sai
}
