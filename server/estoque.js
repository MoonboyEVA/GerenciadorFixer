import { lerConfig } from './banco.js';
import { grupoDe, marcaDe, NOMES_GRUPOS } from './categorias.js';
import { gruposDoProblema, serveNo } from './modelos.js';
import { lerValor, limpar } from './regras.js';
import { procurar, transacao } from './busca.js';

const TIPOS = ['entrada', 'saida', 'contagem'];
export const textoProduto = p => limpar(`${p.nome} ${p.grupo} ${p.marca} ${p.codigo} ${p.barras ?? ''}`);

export function criarEstoque({ db, falhar, texto, eventos }) {
  const produto = id => db.prepare('SELECT * FROM produtos WHERE id = ?').get(Number(id) || 0) ?? falhar('Produto não encontrado', 404);
  const inteiro = (v, erro) => /^\d{1,6}$/.test(String(v ?? '').trim()) ? Number(v) : falhar(erro);
  const mudou = () => eventos.avisar('estoque');
  /** Escrito diferente ("capas", "CAPAS"), mas já existe: usa o que existe. */
  function acertarGrupo(g) {
    const l = limpar(g), existe = db.prepare('SELECT DISTINCT grupo FROM produtos').all().map(x => x.grupo).concat(NOMES_GRUPOS).find(x => limpar(x) === l);
    return existe ?? g.charAt(0).toUpperCase() + g.slice(1);
  }
  function ler(c, id = 0) {
    const preco = lerValor(c.preco);
    if (preco === undefined) falhar('Preço inválido. Exemplo: 25 ou 25,50');
    const nome = texto(c.nome, 120) || falhar('Informe o nome do produto'), barras = texto(c.barras, 40), grupo = texto(c.grupo, 60);
    if (barras) { const outro = db.prepare('SELECT nome FROM produtos WHERE barras = ? AND id != ? AND ativo = 1').get(barras, id); if (outro) falhar(`Este código de barras já é de ${outro.nome}`, 409); }
    return { nome, barras, grupo: grupo ? acertarGrupo(grupo) : grupoDe(nome), marca: texto(c.marca, 60) || (id ? '' : marcaDe(nome)), fornecedor: texto(c.fornecedor, 60), preco: preco ?? 0, minimo: inteiro(c.minimo || 0, 'Quantidade mínima inválida') };
  }
  /** Muda a quantidade e deixa registrado. Quem chama abre a transação. */
  function mexer(id, tipo, qtd, { obs = '', venda = null, ticket = null } = {}) {
    const saldo = produto(id).estoque + qtd;
    db.prepare('UPDATE produtos SET estoque = ?, atualizado_em = ? WHERE id = ?').run(saldo, Date.now(), id);
    db.prepare('INSERT INTO estoque_mov (produto_id, tipo, qtd, saldo, obs, em, venda_id, ticket_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, tipo, qtd, saldo, obs, Date.now(), venda, ticket);
    return saldo;
  }
  function criar(p, codigo, estoque, obs) {
    codigo ??= db.prepare('SELECT max(coalesce(max(codigo), 0), 5000) + 1 n FROM produtos').get().n;
    const id = Number(db.prepare('INSERT INTO produtos (codigo, barras, nome, grupo, marca, fornecedor, preco, minimo, busca, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(codigo, p.barras, p.nome, p.grupo, p.marca, p.fornecedor, p.preco, p.minimo, textoProduto({ ...p, codigo }), Date.now(), Date.now()).lastInsertRowid);
    mexer(id, 'contagem', estoque, { obs });
    return id;
  }
  function corrigir(id, p) {
    const { codigo } = produto(id);
    db.prepare('UPDATE produtos SET nome = ?, barras = ?, grupo = ?, marca = ?, fornecedor = ?, preco = ?, minimo = ?, busca = ?, ativo = 1, mexido = 1, atualizado_em = ? WHERE id = ?')
      .run(p.nome, p.barras, p.grupo, p.marca, p.fornecedor, p.preco, p.minimo, textoProduto({ ...p, codigo }), Date.now(), id);
  }
  function ver(id) {
    const { busca, ...p } = produto(id);
    // As vendas do SMB não viraram movimento: aparecem pelos itens delas.
    const movs = db.prepare(`SELECT tipo, qtd, saldo, obs, em, venda_id venda, ticket_id ticket, NULL os FROM estoque_mov WHERE produto_id = ?1 AND (qtd != 0 OR tipo = 'contagem')
      UNION ALL SELECT 'venda', -i.qtd, NULL, v.numero, v.em, v.id, NULL, v.os FROM venda_itens i JOIN vendas v ON v.id = i.venda_id WHERE i.codigo = ?2 AND v.smb = 1 AND v.situacao IN ('paga', 'sem-valor')
      ORDER BY em DESC LIMIT 60`).all(id, p.codigo);
    const { n, ultima } = db.prepare("SELECT coalesce(sum(i.qtd), 0) n, max(v.em) ultima FROM venda_itens i JOIN vendas v ON v.id = i.venda_id WHERE i.codigo = ? AND v.situacao IN ('paga', 'sem-valor')").get(p.codigo);
    return { ...p, movs, vendidos: n, ultimaVenda: ultima };
  }

  const pecasDe = ticket => db.prepare(`SELECT p.id, p.nome, p.preco, p.estoque, -sum(m.qtd) AS qtd FROM estoque_mov m JOIN produtos p ON p.id = m.produto_id WHERE m.ticket_id = ? GROUP BY p.id HAVING -sum(m.qtd) > 0 ORDER BY min(m.id)`).all(ticket);
  /** Deixa o ticket com exatamente estas peças: o que entrou sai do estoque, o que saiu volta. Quem chama abre a transação. */
  function acertarPecas(ticket, lista, semEstoque) {
    if (!Array.isArray(lista) || lista.length > 30) falhar('Lista de peças inválida');
    const quer = new Map(), tem = new Map(pecasDe(ticket).map(p => [p.id, p.qtd]));
    for (const p of lista) {
      if (!Number.isInteger(p?.qtd) || p.qtd < 1 || p.qtd > 99) falhar('Quantidade inválida');
      quer.set(p.id, (quer.get(p.id) ?? 0) + p.qtd);
    }
    for (const [id, qtd] of tem) if (!quer.has(id)) mexer(id, 'devolucao', qtd, { ticket });
    for (const [id, qtd] of quer) {
      const p = produto(id), mais = qtd - (tem.get(id) ?? 0);
      if (mais > 0 && p.servico) falhar('Isto não é uma peça');
      if (mais > 0 && p.estoque < mais && !semEstoque) falhar(p.estoque > 0 ? `Só tem ${p.estoque} de ${p.nome} no estoque` : `${p.nome} está zerado no estoque`, 409);
      if (mais) mexer(p.id, mais > 0 ? 'conserto' : 'devolucao', -mais, { ticket });
    }
  }

  return {
    produto, mexer, ler, criar, corrigir, pecasDe, acertarPecas, mudou,
    rotas: {
      'GET /api/estoque': ({ busca }) => {
        const onde = ['ativo = 1'], valores = [], filtro = busca.get('filtro'), limite = Math.min(2000, Number(busca.get('limite')) || 80);
        procurar(busca.get('q'), onde, valores);
        if (filtro === 'acabando') onde.push('servico = 0 AND estoque > 0 AND estoque <= max(minimo, 1)');
        if (filtro === 'zerados') onde.push('servico = 0 AND estoque <= 0');
        for (const k of ['grupo', 'marca']) if (busca.get(k)) { onde.push(k + ' = ?'); valores.push(busca.get(k)); }
        const lista = db.prepare(`SELECT id, codigo, nome, grupo, marca, preco, estoque, minimo, servico FROM produtos WHERE ${onde.join(' AND ')} ORDER BY servico, nome COLLATE NOCASE, id LIMIT ?`).all(...valores, limite + 1);
        const contar = k => db.prepare(`SELECT ${k} nome, count(*) n FROM produtos WHERE ativo = 1 AND servico = 0 AND ${k} != '' GROUP BY ${k} ORDER BY n DESC, ${k}`).all();
        return {
          lista: lista.slice(0, limite), mais: lista.length > limite, grupos: contar('grupo'), marcas: contar('marca'),
          ...db.prepare(`SELECT count(*) produtos, coalesce(sum(max(estoque, 0)), 0) unidades, coalesce(sum(estoque > 0 AND estoque <= max(minimo, 1)), 0) acabando, coalesce(sum(estoque <= 0), 0) zerados FROM produtos WHERE ativo = 1 AND servico = 0`).get(),
          smb: lerConfig(db, 'smb') ?? null,
        };
      },
      // Para vender: código exato primeiro, depois o que mais sai.
      'GET /api/estoque/achar': ({ busca }) => {
        const q = texto(busca.get('q'), 80), onde = ['ativo = 1', 'servico = 0'], valores = [];
        if (!q) return [];
        procurar(q, onde, valores);
        const colunas = 'id, codigo, nome, preco, estoque', exato = db.prepare(`SELECT ${colunas}, 1 exato FROM produtos WHERE ativo = 1 AND servico = 0 AND ((barras != '' AND barras = ?1) OR codigo = ?2) ORDER BY barras = ?1 DESC LIMIT 1`).get(q, /^\d{1,9}$/.test(q) ? Number(q) : -1);
        const lista = db.prepare(`SELECT ${colunas}, 0 exato FROM produtos WHERE ${onde.join(' AND ')} ORDER BY estoque <= 0, (SELECT count(*) FROM venda_itens WHERE codigo = produtos.codigo) DESC, nome LIMIT 9`).all(...valores);
        return exato ? [exato, ...lista.filter(p => p.id !== exato.id)].slice(0, 9) : lista;
      },
      // As peças que resolvem os problemas marcados, com as que servem no aparelho na frente.
      'GET /api/estoque/pecas': ({ busca }) => {
        const serve = serveNo(texto(busca.get('modelo'), 120));
        return gruposDoProblema(busca.getAll('problema').slice(0, 30)).map(grupo => {
          const todas = db.prepare('SELECT id, nome, preco, estoque FROM produtos WHERE ativo = 1 AND servico = 0 AND grupo = ? ORDER BY estoque <= 0, nome').all(grupo), servem = todas.filter(p => serve(p.nome));
          return { grupo, servem, outras: todas.filter(p => !servem.includes(p)) };
        });
      },
      'GET /api/estoque/:id': ({ id }) => ver(id),
      'POST /api/estoque': ({ corpo }) => {
        const p = ler(corpo), qtd = inteiro(corpo.estoque || 0, 'Quantidade inválida'), id = transacao(db, () => criar(p, null, qtd, 'Cadastro'));
        mudou();
        return ver(id);
      },
      'PUT /api/estoque/:id': ({ id, corpo }) => { produto(id); corrigir(id, ler(corpo, id)); mudou(); return ver(id); },
      'POST /api/estoque/:id/mover': ({ id, corpo }) => {
        if (!TIPOS.includes(corpo.tipo)) falhar('Movimento inválido');
        const qtd = inteiro(corpo.qtd, 'Informe a quantidade'), p = produto(id), conta = corpo.tipo === 'contagem';
        if (!conta && !qtd) falhar('Informe a quantidade');
        if (corpo.tipo === 'saida' && qtd > p.estoque) falhar(p.estoque > 0 ? `Só tem ${p.estoque} no estoque` : 'Este produto está zerado');
        transacao(db, () => mexer(id, corpo.tipo, conta ? qtd - p.estoque : corpo.tipo === 'entrada' ? qtd : -qtd, { obs: texto(corpo.obs, 200) }));
        mudou();
        return ver(id);
      },
      'DELETE /api/estoque/:id': ({ id }) => { produto(id); db.prepare('UPDATE produtos SET ativo = 0, mexido = 1, atualizado_em = ? WHERE id = ?').run(Date.now(), id); mudou(); return {}; },
      'POST /api/estoque/:id/voltar': ({ id }) => { produto(id); db.prepare('UPDATE produtos SET ativo = 1 WHERE id = ?').run(id); mudou(); return ver(id); },

      // Peças do estoque usadas em um conserto. O preço já está no valor do ticket: aqui só baixa a quantidade.
      'GET /api/tickets/:id/pecas': ({ id }) => pecasDe(id),
      'POST /api/tickets/:id/pecas': ({ id, corpo }) => {
        if (!db.prepare('SELECT 1 FROM tickets WHERE id = ?').get(id)) falhar('Ticket não encontrado', 404);
        const p = produto(corpo.produto), tirar = corpo.qtd === -1;
        if (corpo.qtd !== 1 && !tirar) falhar('Quantidade inválida');
        if (tirar && !(db.prepare('SELECT -sum(qtd) n FROM estoque_mov WHERE ticket_id = ? AND produto_id = ?').get(id, p.id).n > 0)) falhar('Esta peça não está no ticket');
        if (!tirar && p.estoque < 1 && !corpo.semEstoque) falhar(`${p.nome} está zerado no estoque`, 409);
        transacao(db, () => mexer(p.id, tirar ? 'devolucao' : 'conserto', tirar ? 1 : -1, { ticket: id }));
        mudou();
        return {};
      },
    },
  };
}
