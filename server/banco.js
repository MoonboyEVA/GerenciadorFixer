import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { limpar, MODELOS_PADRAO } from './regras.js';

export function abrirBanco(pasta) {
  if (pasta !== ':memory:') mkdirSync(pasta, { recursive: true });
  const db = new DatabaseSync(pasta === ':memory:' ? pasta : join(pasta, 'fernando-cell.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL; -- cada alteração vai para o disco na hora, até com queda de energia
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS config (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      cpf TEXT NOT NULL DEFAULT '',
      telefone TEXT NOT NULL,
      modelo TEXT NOT NULL,
      problemas TEXT NOT NULL DEFAULT '[]',
      descricao TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'fila',
      criado_em INTEGER NOT NULL,
      atualizado_em INTEGER NOT NULL,
      avisado_em INTEGER
    );
    CREATE INDEX IF NOT EXISTS tickets_status ON tickets (status, id);
    CREATE TABLE IF NOT EXISTS contatos (jid TEXT PRIMARY KEY, telefone TEXT, chave TEXT, nome TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS contatos_chave ON contatos (chave);
    CREATE TABLE IF NOT EXISTS lids (lid TEXT PRIMARY KEY, telefone TEXT NOT NULL, chave TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS lids_chave ON lids (chave);
    CREATE TABLE IF NOT EXISTS promocoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      titulo TEXT NOT NULL,
      texto TEXT NOT NULL,
      imagem BLOB, miniatura BLOB,
      criado_em INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sem_promocao (chave TEXT PRIMARY KEY, desde INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS envios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo TEXT NOT NULL,
      telefone TEXT NOT NULL,
      nome TEXT NOT NULL DEFAULT '',
      texto TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'fila',
      erro TEXT NOT NULL DEFAULT '',
      ticket_id INTEGER REFERENCES tickets (id) ON DELETE SET NULL,
      promocao_id INTEGER REFERENCES promocoes (id) ON DELETE SET NULL,
      wa_id TEXT,
      criado_em INTEGER NOT NULL,
      enviado_em INTEGER
    );
    CREATE INDEX IF NOT EXISTS envios_status ON envios (status, id);
    CREATE INDEX IF NOT EXISTS envios_wa ON envios (wa_id);
  `);
  atualizar(db, pasta);
  return db;
}

export const textoBusca = t => limpar(`${t.nome} ${t.modelo} ${t.cpf} ${t.telefone}`);

function atualizar(db, pasta) {
  const versao = db.prepare('PRAGMA user_version').get().user_version;
  if (versao < 2) paraAgenda(db, pasta);
  if (versao < 3) {
    // grupo: aparelhos deixados juntos pelo mesmo cliente (o número do primeiro ticket).
    db.exec(`BEGIN;
      ALTER TABLE tickets ADD COLUMN grupo INTEGER;
      ALTER TABLE tickets ADD COLUMN entrada_em INTEGER;
      CREATE INDEX tickets_grupo ON tickets (grupo) WHERE grupo IS NOT NULL;
      PRAGMA user_version = 3;
      COMMIT`);
  }
  if (versao < 4) {
    // Respostas dos clientes.
    db.exec(`BEGIN;
      CREATE TABLE mensagens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chave TEXT NOT NULL, wa_id TEXT NOT NULL UNIQUE, jid TEXT NOT NULL,
        minha INTEGER NOT NULL, tipo TEXT NOT NULL, texto TEXT NOT NULL, escolha TEXT NOT NULL,
        criado_em INTEGER NOT NULL, lida INTEGER NOT NULL
      );
      CREATE INDEX mensagens_chave ON mensagens (chave, criado_em);
      CREATE TABLE conversas (
        chave TEXT PRIMARY KEY, telefone TEXT NOT NULL, ultima_em INTEGER NOT NULL,
        previa TEXT NOT NULL, nao_lidas INTEGER NOT NULL DEFAULT 0, pedido TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX conversas_ultima ON conversas (ultima_em);
      CREATE INDEX tickets_telefone ON tickets (telefone);
      CREATE INDEX agendamentos_telefone ON agendamentos (telefone);
      CREATE INDEX envios_telefone ON envios (telefone);
      PRAGMA user_version = 4;
      COMMIT`);
  }
  if (versao < 5) paraFaturamento(db);
  if (versao < 6) {
    // Estoque, vendas e clientes. O que veio do programa antigo tem smb preenchido; smb_arquivo guarda cada tabela dele inteira, para nada se perder.
    // Vendas feitas aqui começam em 1000001 e códigos de produto em 5001, para nunca trombar com os do SMB.
    db.exec(`BEGIN;
      CREATE TABLE produtos (
        id INTEGER PRIMARY KEY AUTOINCREMENT, codigo INTEGER NOT NULL UNIQUE, barras TEXT NOT NULL DEFAULT '',
        nome TEXT NOT NULL, grupo TEXT NOT NULL, marca TEXT NOT NULL DEFAULT '', fornecedor TEXT NOT NULL DEFAULT '',
        preco INTEGER NOT NULL DEFAULT 0, estoque INTEGER NOT NULL DEFAULT 0, minimo INTEGER NOT NULL DEFAULT 0,
        servico INTEGER NOT NULL DEFAULT 0, ativo INTEGER NOT NULL DEFAULT 1, smb INTEGER NOT NULL DEFAULT 0, mexido INTEGER NOT NULL DEFAULT 0,
        busca TEXT NOT NULL, criado_em INTEGER NOT NULL, atualizado_em INTEGER NOT NULL
      );
      CREATE INDEX produtos_barras ON produtos (barras) WHERE barras != '';
      CREATE TABLE clientes (
        id INTEGER PRIMARY KEY AUTOINCREMENT, smb INTEGER UNIQUE, nome TEXT NOT NULL, telefone TEXT NOT NULL DEFAULT '', cpf TEXT NOT NULL DEFAULT '', obs TEXT NOT NULL DEFAULT '',
        ativo INTEGER NOT NULL DEFAULT 1, mexido INTEGER NOT NULL DEFAULT 0, busca TEXT NOT NULL, criado_em INTEGER NOT NULL, atualizado_em INTEGER NOT NULL
      );
      CREATE INDEX clientes_telefone ON clientes (telefone);
      CREATE TABLE vendas (
        id INTEGER PRIMARY KEY, smb INTEGER NOT NULL DEFAULT 0, numero TEXT NOT NULL, em INTEGER NOT NULL, situacao TEXT NOT NULL, valor INTEGER NOT NULL, desconto INTEGER NOT NULL DEFAULT 0, troco INTEGER NOT NULL DEFAULT 0,
        pagamento TEXT NOT NULL DEFAULT '', cliente_id INTEGER REFERENCES clientes (id) ON DELETE SET NULL, cliente TEXT NOT NULL DEFAULT '', telefone TEXT NOT NULL DEFAULT '',
        os INTEGER, aparelho TEXT NOT NULL DEFAULT '', problema TEXT NOT NULL DEFAULT '', servico TEXT NOT NULL DEFAULT '', usuario TEXT NOT NULL DEFAULT '', busca TEXT NOT NULL, cancelada_em INTEGER,
        chave TEXT UNIQUE -- a mesma venda enviada duas vezes conta uma vez só
      );
      CREATE INDEX vendas_em ON vendas (em);
      CREATE INDEX vendas_cliente ON vendas (cliente_id);
      CREATE TABLE venda_itens (
        id INTEGER PRIMARY KEY, venda_id INTEGER NOT NULL REFERENCES vendas (id) ON DELETE CASCADE,
        codigo INTEGER NOT NULL, nome TEXT NOT NULL, qtd REAL NOT NULL, unitario INTEGER NOT NULL, total INTEGER NOT NULL
      );
      CREATE INDEX venda_itens_venda ON venda_itens (venda_id);
      CREATE INDEX venda_itens_codigo ON venda_itens (codigo);
      CREATE TABLE venda_pagamentos (venda_id INTEGER NOT NULL REFERENCES vendas (id) ON DELETE CASCADE, forma TEXT NOT NULL, valor INTEGER NOT NULL);
      CREATE INDEX venda_pagamentos_venda ON venda_pagamentos (venda_id);
      CREATE TABLE estoque_mov (
        id INTEGER PRIMARY KEY AUTOINCREMENT, produto_id INTEGER NOT NULL REFERENCES produtos (id) ON DELETE CASCADE,
        tipo TEXT NOT NULL, qtd INTEGER NOT NULL, saldo INTEGER, obs TEXT NOT NULL DEFAULT '', em INTEGER NOT NULL, smb INTEGER NOT NULL DEFAULT 0,
        venda_id INTEGER REFERENCES vendas (id) ON DELETE SET NULL, ticket_id INTEGER REFERENCES tickets (id) ON DELETE SET NULL
      );
      CREATE INDEX estoque_mov_produto ON estoque_mov (produto_id, em);
      CREATE INDEX estoque_mov_ticket ON estoque_mov (ticket_id) WHERE ticket_id IS NOT NULL;
      CREATE INDEX estoque_mov_venda ON estoque_mov (venda_id) WHERE venda_id IS NOT NULL;
      CREATE TABLE smb_arquivo (tabela TEXT PRIMARY KEY, linhas INTEGER NOT NULL, dados BLOB NOT NULL);
      ALTER TABLE tickets ADD COLUMN pagamento TEXT NOT NULL DEFAULT '';
      INSERT INTO clientes (nome, telefone, cpf, busca, criado_em, atualizado_em) SELECT nome, telefone, cpf, lower(nome) || ' ' || cpf || ' ' || telefone, criado_em, atualizado_em FROM tickets WHERE id IN (SELECT max(id) FROM tickets GROUP BY telefone);
      PRAGMA user_version = 6;
      COMMIT`);
  }
  // Porcentagem somada às peças na conta do valor do serviço.
  if (versao < 7) db.exec('BEGIN; ALTER TABLE tickets ADD COLUMN acrescimo REAL; PRAGMA user_version = 7; COMMIT');
  // Ou a mão de obra em valor fixo: o técnico escolhe um dos dois.
  if (versao < 8) db.exec('BEGIN; ALTER TABLE tickets ADD COLUMN mao_obra INTEGER; PRAGMA user_version = 8; COMMIT');
}

/** pago_em: quando o dinheiro entrou. pago_auto: marcado sozinho pela entrega, e desfeito junto com ela. */
function paraFaturamento(db) {
  db.exec('BEGIN');
  try {
    db.exec(`
      ALTER TABLE mensagens DROP COLUMN escolha;
      ALTER TABLE conversas DROP COLUMN pedido;
      ALTER TABLE tickets ADD COLUMN pago_em INTEGER;
      ALTER TABLE tickets ADD COLUMN pago_auto INTEGER NOT NULL DEFAULT 0;
      CREATE INDEX tickets_pago ON tickets (pago_em) WHERE pago_em IS NOT NULL;
      UPDATE tickets SET pago_em = atualizado_em, pago_auto = 1 WHERE status = 'entregue' AND valor > 0;
    `);
    // Textos salvos sem mudança acompanham os novos; os que foram escritos na loja ficam como estão.
    const m = lerConfig(db, 'modelos');
    if (m) {
      for (const k of ['respostaOk', 'respostaTecnico', 'respostaPrevisao']) delete m[k];
      for (const k of ['entrada', 'previsao']) if (/Qualquer dúvida, é só responder( aqui)?\.$/.test(m[k] ?? '')) m[k] = m[k].replace(/Qualquer dúvida, é só responder( aqui)?\.$/, 'Caso tenha alguma dúvida, é só chamar a gente por aqui.');
      gravarConfig(db, 'modelos', m);
    }
    db.exec('PRAGMA user_version = 5; COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

function paraAgenda(db, pasta) {
  if (pasta !== ':memory:' && db.prepare('SELECT count(*) n FROM tickets').get().n) {
    mkdirSync(join(pasta, 'copias'), { recursive: true });
    const copia = join(pasta, 'copias', 'antes-da-agenda.db');
    if (!existsSync(copia)) db.prepare('VACUUM INTO ?').run(copia);
  }
  db.exec('BEGIN');
  try {
    db.exec(`
      ALTER TABLE tickets ADD COLUMN valor INTEGER;
      ALTER TABLE tickets ADD COLUMN previsao INTEGER;
      ALTER TABLE tickets ADD COLUMN triagem TEXT;
      ALTER TABLE tickets ADD COLUMN busca TEXT NOT NULL DEFAULT '';
      CREATE INDEX tickets_previsao ON tickets (previsao) WHERE previsao IS NOT NULL;
      CREATE TABLE anexos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_id INTEGER NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
        arquivo TEXT NOT NULL, tipo TEXT NOT NULL, mime TEXT NOT NULL, tamanho INTEGER NOT NULL,
        situacao TEXT NOT NULL, mini BLOB, criado_em INTEGER NOT NULL
      );
      CREATE INDEX anexos_ticket ON anexos (ticket_id);
      CREATE TABLE agendamentos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        inicio INTEGER NOT NULL, duracao INTEGER NOT NULL,
        nome TEXT NOT NULL, telefone TEXT NOT NULL DEFAULT '', modelo TEXT NOT NULL DEFAULT '',
        servico TEXT NOT NULL DEFAULT '', observacao TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'marcado',
        ticket_id INTEGER REFERENCES tickets (id) ON DELETE SET NULL,
        lembrado_em INTEGER, criado_em INTEGER NOT NULL
      );
      CREATE INDEX agendamentos_inicio ON agendamentos (inicio);
      ALTER TABLE envios ADD COLUMN agendamento_id INTEGER REFERENCES agendamentos (id) ON DELETE SET NULL;
      CREATE INDEX envios_ticket ON envios (ticket_id);
      CREATE INDEX envios_agendamento ON envios (agendamento_id);
    `);
    const por = db.prepare('UPDATE tickets SET busca = ? WHERE id = ?');
    for (const t of db.prepare('SELECT id, nome, modelo, cpf, telefone FROM tickets').all()) por.run(textoBusca(t), t.id);
    db.exec('PRAGMA user_version = 2; COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export const lerConfig = (db, chave) => {
  const l = db.prepare('SELECT valor FROM config WHERE chave = ?').get(chave);
  return l ? JSON.parse(l.valor) : undefined;
};

/** Os textos das mensagens, com o que foi mudado em Ajustes. */
export const lerModelos = db => ({ ...MODELOS_PADRAO, ...lerConfig(db, 'modelos') });

/** Os dados da loja para o papel impresso. Enquanto ninguém escreve em Ajustes, valem os que vieram do SMB. */
export function lerLoja(db) {
  const minha = lerConfig(db, 'loja');
  if (minha) return minha;
  const l = db.prepare("SELECT dados FROM smb_arquivo WHERE tabela = 'Tbl_Cad_Empresa'").get(), e = l ? JSON.parse(gunzipSync(l.dados))[0] ?? {} : {};
  const linhas = v => String(v ?? '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  // O nome já vai grande no alto da folha.
  return { dados: linhas(e.Cadastro_Empresa).filter(x => !/^fernando\s*cell$/i.test(x)).join('\n'), garantia: linhas(e.Dados_os).join('\n') };
}

export const gravarConfig = (db, chave, valor) =>
  db.prepare('INSERT INTO config VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor')
    .run(chave, JSON.stringify(valor));

/** Uma cópia por dia, guardando as 7 últimas. */
export function copiaDiaria(db, pasta, hoje = new Date()) {
  const destino = join(pasta, 'copias');
  mkdirSync(destino, { recursive: true });
  const dia = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
  const arquivo = join(destino, `copia-${dia}.db`);
  if (!existsSync(arquivo)) db.prepare('VACUUM INTO ?').run(arquivo);
  const copias = readdirSync(destino).filter(n => /^copia-\d{4}-\d\d-\d\d\.db$/.test(n)).sort();
  for (const velha of copias.slice(0, -7)) rmSync(join(destino, velha));
}
