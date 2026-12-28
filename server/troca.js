/** Exportar e importar: só o estoque (planilha ou JSON), a loja inteira (JSON), ou direto do programa antigo. */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gravarConfig, lerConfig } from './banco.js';
import { transacao } from './busca.js';
import { grupoDe, marcaDe } from './categorias.js';
import { lerValor, limpar } from './regras.js';
import { importarSmb } from './smb.js';

const COLUNAS = { codigo: 'Código', barras: 'Código de barras', nome: 'Nome', grupo: 'Grupo', marca: 'Marca', fornecedor: 'Fornecedor', preco: 'Preço', estoque: 'Quantidade', minimo: 'Mínimo' };
const LOJA = ['clientes', 'produtos', 'vendas', 'venda_itens', 'venda_pagamentos', 'estoque_mov', 'smb_arquivo'];
const EXPORTADOR = fileURLToPath(new URL('../guardiao/smb/exportar.ps1', import.meta.url));
const dia = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
const emReais = c => (c / 100).toFixed(2).replace('.', ',');

/** Planilha brasileira: separada por ponto e vírgula, com aspas quando o texto precisa. Aceita também vírgula e tabulação. */
export function lerPlanilha(t) {
  t = t.replace(/^\uFEFF/, '').replace(/^sep=.*\r?\n/i, '');
  const primeira = t.slice(0, t.search(/\r?\n|$/)), sep = [';', '\t', ','].sort((a, b) => primeira.split(b).length - primeira.split(a).length)[0];
  const linhas = [[]];
  let campo = '', aspas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) { if (c !== '"') campo += c; else if (t[i + 1] === '"') { campo += '"'; i++; } else aspas = false; }
    else if (c === '"' && !campo) aspas = true;
    else if (c === sep) { linhas.at(-1).push(campo); campo = ''; }
    else if (c === '\n') { linhas.at(-1).push(campo.replace(/\r$/, '')); campo = ''; linhas.push([]); }
    else campo += c;
  }
  linhas.at(-1).push(campo);
  const [titulos, ...resto] = linhas, chave = v => Object.keys(COLUNAS).find(k => [k, limpar(COLUNAS[k])].includes(limpar(v).trim())) ?? ({ produto: 'nome', qtd: 'estoque', categoria: 'grupo', 'preco de venda': 'preco' })[limpar(v).trim()];
  const chaves = titulos.map(chave);
  return { chaves, linhas: resto.filter(l => l.some(x => x.trim())).map(l => Object.fromEntries(chaves.map((k, i) => [k, (l[i] ?? '').trim()]).filter(([k]) => k))) };
}

export function criarTroca({ db, falhar, texto, eventos, estoque, pasta }) {
  let trazendo = false;
  const mudou = () => { for (const n of ['estoque', 'vendas', 'clientes', 'faturamento']) eventos.avisar(n); };
  const produtos = () => db.prepare('SELECT codigo, barras, nome, grupo, marca, fornecedor, preco, estoque, minimo FROM produtos WHERE ativo = 1 AND servico = 0 ORDER BY grupo, nome').all();
  const instalacao = () => { let id = lerConfig(db, 'instalacao'); if (!id) gravarConfig(db, 'instalacao', id = randomUUID()); return id; };
  function copiar() {
    if (!pasta) return;
    const arquivo = join(pasta, 'copias', 'antes-de-importar.db');
    mkdirSync(join(pasta, 'copias'), { recursive: true });
    rmSync(arquivo, { force: true });
    db.prepare('VACUUM INTO ?').run(arquivo);
  }

  function exportar(que) {
    const em = new Date().toISOString();
    if (que === 'planilha') {
      const cel = v => /[;"\r\n]/.test(v) ? `"${String(v).replaceAll('"', '""')}"` : v;
      const linhas = produtos().map(p => Object.keys(COLUNAS).map(k => cel(k === 'preco' ? emReais(p.preco) : p[k])).join(';'));
      return { nome: `estoque-${dia()}.csv`, tipo: 'text/csv', conteudo: '\uFEFF' + [Object.values(COLUNAS).join(';'), ...linhas].join('\r\n') + '\r\n' };
    }
    if (que === 'estoque') return { nome: `estoque-${dia()}.json`, tipo: 'application/json', conteudo: JSON.stringify({ formato: 'fernando-cell-estoque', versao: 1, em, produtos: produtos().map(p => ({ ...p, preco: p.preco / 100 })) }, null, 2) };
    if (que !== 'loja') falhar('Escolha o que exportar');
    const dados = Object.fromEntries(LOJA.map(t => [t, db.prepare(`SELECT * FROM ${t}`).all()]));
    dados.smb_arquivo = dados.smb_arquivo.map(l => ({ ...l, dados: Buffer.from(l.dados).toString('base64') }));
    return { nome: `loja-${dia()}.json`, tipo: 'application/json', conteudo: JSON.stringify({ formato: 'fernando-cell-loja', versao: 1, em, instalacao: instalacao(), smb: lerConfig(db, 'smb') ?? null, contagem: Object.fromEntries(LOJA.map(t => [t, dados[t].length])), dados }) };
  }

  function conferirEstoque(linhas) {
    if (!linhas.length) falhar('O arquivo não tem produtos');
    if (linhas.length > 50_000) falhar('O arquivo tem produtos demais');
    const novos = [], mudam = [], erros = [], vistos = new Set();
    let iguais = 0, quantidades = 0;
    const porCodigo = db.prepare('SELECT * FROM produtos WHERE codigo = ?'), nomes = new Map(db.prepare('SELECT * FROM produtos WHERE ativo = 1').all().map(p => [limpar(p.nome).trim(), p]));
    linhas.forEach((l, i) => {
      try {
        const codigo = String(l.codigo ?? '').trim();
        if (codigo && !/^\d{1,9}$/.test(codigo)) falhar('código inválido');
        const ja = codigo ? porCodigo.get(Number(codigo)) : nomes.get(limpar(l.nome).trim());
        if (ja?.servico) return;
        const tem = k => l[k] !== undefined, preco = !tem('preco') ? ja?.preco ?? 0 : typeof l.preco === 'number' ? Math.round(l.preco * 100) : lerValor(l.preco) ?? (String(l.preco).trim() ? NaN : 0);
        if (!Number.isSafeInteger(preco) || preco < 0) falhar(`preço "${l.preco}" inválido`);
        const inteiro = (k, padrao, re) => { const v = String(l[k] ?? '').trim(); return !tem(k) || !v ? padrao : re.test(v) ? Number(v) : falhar(`${COLUNAS[k].toLowerCase()} "${v}" inválida`); };
        const nome = tem('nome') ? texto(l.nome, 120) : ja?.nome;
        if (!nome) falhar('sem nome');
        const campo = k => tem(k) ? texto(l[k], 60) : ja?.[k] ?? '', barras = texto(tem('barras') ? l.barras : ja?.barras, 40);
        if (/^\d[.,]\d+E\+\d+$/i.test(barras)) falhar('o Excel estragou o código de barras. Formate a coluna como Texto');
        const p = { nome, barras, grupo: campo('grupo') || grupoDe(nome), marca: tem('marca') || ja ? campo('marca') : marcaDe(nome), fornecedor: campo('fornecedor'), preco, minimo: inteiro('minimo', ja?.minimo ?? 0, /^\d{1,6}$/) };
        const qtd = inteiro('estoque', ja?.estoque ?? 0, /^-?\d{1,6}$/), chave = ja ? 'p' + ja.id : 'n' + (codigo || limpar(nome));
        if (vistos.has(chave)) falhar(`"${nome}" aparece duas vezes`);
        vistos.add(chave);
        if (!ja) return novos.push({ p, qtd, codigo: codigo ? Number(codigo) : null });
        const cadastro = !ja.ativo || Object.keys(p).some(k => p[k] !== ja[k]);
        if (!cadastro && qtd === ja.estoque) return iguais++;
        if (qtd !== ja.estoque) quantidades++;
        mudam.push({ p, qtd, ja, cadastro });
      } catch (e) { if (!e.status) throw e; erros.push(`Linha ${i + 2}: ${e.message}`); }
    });
    if (erros.length) falhar(`Nada foi importado. ${erros.slice(0, 3).join('. ')}${erros.length > 3 ? `. E mais ${erros.length - 3}` : ''}`);
    return { novos, mudam, iguais, quantidades };
  }
  function importarEstoque(linhas, conferir) {
    const { novos, mudam, iguais, quantidades } = conferirEstoque(linhas), resumo = { que: 'estoque', novos: novos.length, mudam: mudam.length, iguais, quantidades };
    if (conferir) return resumo;
    copiar();
    transacao(db, () => {
      // Primeiro os que já trazem código, para um código novo não ocupar o lugar deles.
      for (const n of [...novos.filter(x => x.codigo), ...novos.filter(x => !x.codigo)]) estoque.criar(n.p, n.codigo, n.qtd, 'Importação');
      for (const m of mudam) {
        if (m.cadastro) estoque.corrigir(m.ja.id, m.p);
        if (m.qtd !== m.ja.estoque) estoque.mexer(m.ja.id, 'contagem', m.qtd - m.ja.estoque, { obs: 'Importação' });
      }
    });
    mudou();
    return resumo;
  }

  function importarLoja(a, conferir) {
    if (a.versao !== 1) falhar('Este arquivo é de uma versão mais nova do app');
    for (const t of LOJA) if (!Array.isArray(a.dados?.[t]) || a.dados[t].length !== a.contagem?.[t]) falhar('O arquivo está incompleto. Exporte de novo.');
    const contar = t => db.prepare(`SELECT count(*) n FROM ${t}`).get().n;
    const resumo = { que: 'loja', em: a.em, produtos: a.contagem.produtos, vendas: a.contagem.vendas, clientes: a.contagem.clientes, saem: { produtos: contar('produtos'), vendas: contar('vendas'), clientes: contar('clientes') } };
    if (conferir) return resumo;
    copiar();
    const mesma = a.instalacao === instalacao(), tickets = new Set(db.prepare('SELECT id FROM tickets').all().map(t => t.id));
    try {
      transacao(db, () => {
        db.exec('PRAGMA defer_foreign_keys = ON');
        for (const t of [...LOJA].reverse()) db.exec(`DELETE FROM ${t}`);
        for (const t of LOJA) {
          const colunas = db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name), por = db.prepare(`INSERT INTO ${t} (${colunas.join(', ')}) VALUES (${colunas.map(() => '?').join(', ')})`);
          for (const l of a.dados[t]) por.run(...colunas.map(c => {
            if (t === 'smb_arquivo' && c === 'dados') return Buffer.from(String(l.dados), 'base64');
            // O número do ticket só quer dizer a mesma coisa no computador em que nasceu.
            if (c === 'ticket_id' && !(mesma && tickets.has(l.ticket_id))) return null;
            return l[c] ?? null;
          }));
        }
        if (a.smb) gravarConfig(db, 'smb', a.smb);
        if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('ligações quebradas');
      });
    } catch (e) { console.error(e); falhar('O arquivo está com defeito. Nada foi mudado aqui.'); }
    mudou();
    return resumo;
  }

  return {
    'GET /api/exportar': ({ busca }) => exportar(busca.get('que')),
    'POST /api/importar': ({ corpo }) => {
      const t = String(corpo.texto ?? '').replace(/^\uFEFF/, '').trim(), conferir = corpo.confirmado !== true;
      if (!t) falhar('O arquivo está vazio');
      if (!/^[[{]/.test(t)) {
        const { chaves, linhas } = lerPlanilha(t);
        if (!chaves.includes('nome') && !chaves.includes('codigo')) falhar('Não reconheci este arquivo. A primeira linha da planilha precisa ter os títulos, como Código, Nome, Preço e Quantidade.');
        return importarEstoque(linhas, conferir);
      }
      let a;
      try { a = JSON.parse(t); } catch { falhar('O arquivo está com defeito ou incompleto'); }
      if (a.formato === 'fernando-cell-loja') return importarLoja(a, conferir);
      const lista = Array.isArray(a) ? a : a.formato === 'fernando-cell-estoque' ? a.produtos : null;
      if (!Array.isArray(lista) || lista.some(l => !l || typeof l !== 'object')) falhar('Não reconheci este arquivo');
      return importarEstoque(lista, conferir);
    },
    // Lê a pasta do SMB neste computador e importa na hora.
    'POST /api/smb': async ({ corpo }) => {
      if (!pasta || process.platform !== 'win32') falhar('Só funciona no Windows');
      const origem = texto(corpo.pasta, 400).replace(/^"|"$/g, '');
      if (origem && !(/^[a-z]:[\\/]/i.test(origem) && statSync(origem, { throwIfNoEntry: false })?.isDirectory())) falhar('Não achei esta pasta');
      if (trazendo) falhar('Já estou lendo o SMB. Espere terminar.', 409);
      trazendo = true;
      try {
        const { codigo, saida } = await new Promise((ok, ruim) => {
          const p = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', EXPORTADOR, ...origem ? [origem] : []], { windowsHide: true, timeout: 240_000, env: { ...process.env, FERNANDO_DADOS: pasta, FERNANDO_APP: '1' } });
          let saida = '';
          for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', d => { saida += d; });
          p.on('error', ruim).on('close', codigo => ok({ codigo, saida }));
        });
        if (codigo) falhar(saida.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^Lendo /.test(l)).join(' ').slice(0, 300) || 'Não deu para ler o SMB');
        const r = importarSmb(db, pasta, { deNovo: true, trocarEstoque: corpo.trocarEstoque === true });
        mudou();
        return r;
      } finally { trazendo = false; }
    },
  };
}
