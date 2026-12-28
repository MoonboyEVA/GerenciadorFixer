import { chaveTelefone, soDigitos } from './regras.js';

const usuario = jid => String(jid).split('@')[0].split(':')[0];
const ehPn = jid => /@s\.whatsapp\.net$/.test(jid ?? '');
const ehLid = jid => /@lid$/.test(jid ?? '');
const base = jid => `${usuario(jid)}@${String(jid).split('@')[1]}`;

/** Nomes salvos na agenda do WhatsApp conectado. */
export function criarContatos(db) {
  const sql = {
    gravar: db.prepare(`INSERT INTO contatos VALUES (?, ?, ?, ?) ON CONFLICT (jid) DO UPDATE SET
      nome = excluded.nome, telefone = coalesce(excluded.telefone, telefone), chave = coalesce(excluded.chave, chave)`),
    apagar: db.prepare('DELETE FROM contatos WHERE jid = ?'),
    lid: db.prepare('INSERT OR REPLACE INTO lids VALUES (?, ?, ?)'),
    porChave: db.prepare(`SELECT nome FROM contatos WHERE chave = ?1
      UNION ALL SELECT c.nome FROM lids l JOIN contatos c ON c.jid = l.lid WHERE l.chave = ?1 LIMIT 1`),
    telefoneDoLid: db.prepare('SELECT telefone FROM lids WHERE lid = ?'),
    todos: db.prepare(`SELECT c.nome, coalesce(c.telefone, l.telefone) AS telefone
      FROM contatos c LEFT JOIN lids l ON l.lid = c.jid
      WHERE coalesce(c.telefone, l.telefone) IS NOT NULL ORDER BY c.nome COLLATE NOCASE`),
  };
  const transacao = fn => {
    db.exec('BEGIN');
    try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  const mapear = pares => transacao(() => {
    for (const { lid, pn } of pares) {
      if (!ehLid(lid) || !pn) continue;
      const tel = soDigitos(usuario(pn));
      if (tel) sql.lid.run(base(lid), tel, chaveTelefone(tel));
    }
  });

  return {
    mapear,
    salvar(lista) {
      transacao(() => {
        for (const c of lista) {
          if (!c.id || !c.name) continue;
          const pn = ehPn(c.phoneNumber) ? c.phoneNumber : ehPn(c.id) ? c.id : null;
          const tel = pn ? usuario(pn) : null;
          sql.gravar.run(base(c.id), tel, tel && chaveTelefone(tel), c.name.trim());
        }
      });
      mapear(lista.filter(c => c.lid && ehPn(c.phoneNumber ?? c.id)).map(c => ({ lid: c.lid, pn: c.phoneNumber ?? c.id })));
    },
    /** Contato apagado da agenda chega como atualização com name indefinido. */
    atualizar(lista) {
      for (const c of lista) if (c.id && 'name' in c && !c.name) sql.apagar.run(base(c.id));
      this.salvar(lista);
    },
    nome: telefone => sql.porChave.get(chaveTelefone(telefone))?.nome ?? '',
    /** O mesmo celular pode estar guardado com e sem o nono dígito: o nome novo vale para todos. */
    renomear: (telefone, nome) => db.prepare('UPDATE contatos SET nome = ?1 WHERE chave = ?2 OR jid IN (SELECT lid FROM lids WHERE chave = ?2)').run(nome, chaveTelefone(telefone)),
    telefoneDe(jid) {
      if (ehPn(jid)) return usuario(jid);
      return ehLid(jid) ? sql.telefoneDoLid.get(base(jid))?.telefone ?? null : null;
    },
    buscar(termo) {
      const limpar = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
      const q = limpar(termo ?? ''), dig = soDigitos(termo);
      return sql.todos.all()
        .filter(c => limpar(c.nome).includes(q) || (dig.length > 2 && c.telefone.includes(dig))).slice(0, 40);
    },
    total: () => db.prepare('SELECT count(*) n FROM contatos').get().n,
    limpar: () => db.exec('DELETE FROM contatos; DELETE FROM lids'),
  };
}
