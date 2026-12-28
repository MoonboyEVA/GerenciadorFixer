import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gravarConfig, lerConfig } from './banco.js';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const DIA = 864e5, INTERVALO = 5 * DIA;
/** Versão recém-publicada espera uns dias: se tiver defeito ou for maliciosa, costuma ser descoberta nesse tempo. */
const QUARENTENA = 3 * DIA;

const lerJson = arq => JSON.parse(readFileSync(arq, 'utf8'));
export const comparar = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

/** A mais nova da mesma linha principal que já passou da quarentena; nunca volta para trás. */
export function escolherVersao(atual, datas, limite) {
  return Object.entries(datas).filter(([v, d]) => /^\d+\.\d+\.\d+$/.test(v) && v.split('.')[0] === atual.split('.')[0] && Date.parse(d) <= limite && comparar(v, atual) > 0)
    .map(([v]) => v).sort(comparar).at(-1) ?? atual;
}

/** Compara dois package-lock: só vale a pena trocar se algo subiu e nada desceu. */
export function mudancas(antes, depois) {
  const v = l => Object.fromEntries(Object.entries(l.packages).filter(([k, p]) => k && !p.optional && !p.peer).map(([k, p]) => [k.replace(/^node_modules\//, ''), p.version]));
  const a = v(antes), d = v(depois), subiu = [], desceu = [];
  for (const k in d) { const c = a[k] && comparar(d[k].split('-')[0], a[k].split('-')[0]); if (c > 0) subiu.push(`${k} ${d[k]}`); if (c < 0) desceu.push(k); }
  return { subiu, desceu };
}

function rodar(args, cwd, limite) {
  return new Promise((ok, falha) => {
    const p = spawn(process.execPath, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    try { setPriority(p.pid, constants.priority.PRIORITY_LOW); } catch {}
    let saida = '', erro = '';
    const t = setTimeout(() => p.kill(), limite);
    p.stdout.on('data', x => { saida += x; }); p.stderr.on('data', x => { erro += x; });
    p.on('error', falha);
    p.on('close', c => { clearTimeout(t); c === 0 ? ok(saida) : falha(new Error((erro || saida).trim().slice(-600) || 'Tempo esgotado')); });
  });
}

/**
 * Mantém as bibliotecas em dia sem parar o app: baixa em segundo plano para uma pasta separada, testa de verdade
 * e só então passa a usar, na próxima vez que ligar. As versões da instalação ficam intactas como reserva.
 */
export function criarModulos({ db, pasta, registrar, aoMudar = () => {}, executar = rodar }) {
  const onde = join(pasta, 'modulos');
  let e = { ativo: null, primeira: Date.now(), verificado: null, tentar: null, situacao: '', inicios: 0, deps: null, recusado: null, ...lerConfig(db, 'modulos') };
  let andando = null;
  const gravar = n => { e = { ...e, ...n }; gravarConfig(db, 'modulos', e); aoMudar(); };
  const versao = (d, nome) => lerJson(join(d, 'node_modules', nome, 'package.json')).version;
  const dir = () => {
    try {
      const d = e.ativo && join(onde, e.ativo);
      // Uma instalação mais nova do app vale mais do que a última atualização baixada.
      return d && comparar(versao(d, 'baileys'), versao(RAIZ, 'baileys')) >= 0 ? d : RAIZ;
    } catch { return RAIZ; }
  };
  // Decidido uma vez por execução: a versão nova só entra quando o app liga de novo.
  let emUso = dir();
  const voltar = motivo => { registrar(new Error(`Atualização ${e.ativo} desfeita: ${motivo}`)); emUso = RAIZ; gravar({ recusado: e.deps, ativo: null, deps: null, inicios: 0, situacao: 'A última atualização deu problema e foi desfeita. O app segue com a versão anterior.' }); };

  async function atualizar() {
    const npm = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    const base = dir(), nomes = Object.keys(lerJson(join(RAIZ, 'package.json')).dependencies);
    const novo = new Date().toISOString().replace(/\D/g, '').slice(0, 14), destino = join(onde, novo);
    try {
      if (!existsSync(npm)) throw new Error('npm não encontrado');
      mkdirSync(destino, { recursive: true });
      let limite = Date.now() - QUARENTENA;
      const deps = {};
      for (const n of nomes) {
        const datas = JSON.parse(await executar([npm, 'view', n, 'time', '--json'], destino, 90_000)), atual = versao(base, n);
        deps[n] = escolherVersao(atual, datas, limite);
        if (deps[n] === atual && datas[atual]) limite = Math.max(limite, Date.parse(datas[atual]) + 60_000);
      }
      const escolhidas = JSON.stringify(deps);
      if (escolhidas === e.recusado) {
        rmSync(destino, { recursive: true, force: true });
        return gravar({ verificado: Date.now(), tentar: null, situacao: 'A versão mais nova deu problema aqui. Esperando a próxima; o app segue normal.' });
      }
      writeFileSync(join(destino, 'package.json'), JSON.stringify({ name: 'fernando-cell-modulos', private: true, dependencies: deps }));
      const comuns = ['--ignore-scripts', '--omit=optional', '--no-audit', '--no-fund', '--before=' + new Date(limite).toISOString()];
      await executar([npm, 'install', '--package-lock-only', ...comuns], destino, 180_000);
      const m = mudancas(lerJson(join(base, 'package-lock.json')), lerJson(join(destino, 'package-lock.json')));
      if (!m.subiu.length || m.desceu.length) {
        rmSync(destino, { recursive: true, force: true });
        return gravar({ verificado: Date.now(), tentar: null, situacao: m.subiu.length ? 'Tudo certo. Há versões novas em observação; entram depois de alguns dias sem problemas.' : 'Tudo em dia.' });
      }
      await executar([npm, 'ci', ...comuns.slice(0, 4)], destino, 600_000);
      // Prova real: carrega tudo e pede um QR Code ao WhatsApp com uma sessão descartável.
      await executar(['--disable-warning=ExperimentalWarning', join(RAIZ, 'server', 'testar-modulos.js'), destino], RAIZ, 90_000);
      gravar({ ativo: novo, deps: escolhidas, inicios: 0, verificado: Date.now(), tentar: null, situacao: `Atualização pronta (${m.subiu.length} ${m.subiu.length === 1 ? 'item' : 'itens'}). Entra em uso na próxima vez que o app ligar.` });
      for (const d of readdirSync(onde)) if (d !== novo && join(onde, d) !== emUso) rmSync(join(onde, d), { recursive: true, force: true });
    } catch (erro) {
      rmSync(destino, { recursive: true, force: true });
      registrar(erro);
      gravar({ tentar: Date.now() + DIA, situacao: 'Não consegui verificar agora. Tento de novo amanhã; o app segue normal.' });
    }
  }

  return {
    /** Três quedas seguidas logo depois de ligar com uma versão nova: volta para a da instalação. */
    iniciou() {
      if (e.ativo && e.inicios >= 3) voltar('o app não ficou de pé');
      gravar({ inicios: e.inicios + 1 });
      setTimeout(() => gravar({ inicios: 0 }), 90_000).unref();
    },
    /** Fechamento normal não conta como queda. */
    encerrou() { gravar({ inicios: 0 }); },
    async carregar(nome) {
      const de = d => { const p = join(d, 'node_modules', nome); return import(pathToFileURL(join(p, lerJson(join(p, 'package.json')).main)).href); };
      try { return await de(emUso); } catch (erro) { if (emUso === RAIZ) throw erro; voltar(erro.message); return de(RAIZ); }
    },
    devida: () => Date.now() >= (e.tentar ?? (e.verificado ?? e.primeira) + INTERVALO),
    verificar: () => andando ??= atualizar().finally(() => { andando = null; aoMudar(); }),
    estado: () => ({ verificado: e.verificado, situacao: andando ? 'Verificando em segundo plano.' : e.situacao, andando: !!andando, versao: versao(emUso, 'baileys'), node: process.versions.node, proxima: e.tentar ?? (e.verificado ?? e.primeira) + INTERVALO }),
  };
}
