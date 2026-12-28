import { chaveTelefone } from './regras.js';

const dormir = ms => new Promise(r => setTimeout(r, ms));

/** A mensagem de entrada é uma só para todos os aparelhos deixados juntos. */
const marcarEntrada = (db, id, em) => db.prepare(`UPDATE tickets SET entrada_em = ?2 WHERE id = ?1 OR (grupo = (SELECT grupo FROM tickets WHERE id = ?1) AND telefone = (SELECT telefone FROM tickets WHERE id = ?1))`).run(id, em);

/** Envia uma mensagem por vez. Promoção vai mais devagar para não sobrecarregar o número da loja. */
export function criarFila({ db, wa, aoMudar, ritmo = { promo: 8000 }, ritmoAviso = 2000, espera = 2000 }) {
  // O que ficou pela metade no último fechamento não é reenviado sozinho: poderia chegar duplicado ou atrasado.
  db.prepare("UPDATE envios SET status = 'falhou', erro = 'O app foi fechado antes do envio' WHERE status IN ('fila', 'enviando')").run();

  const proximo = db.prepare("SELECT * FROM envios WHERE status = 'fila' ORDER BY tipo = 'promo', tipo != 'conversa', id LIMIT 1");
  const bloqueado = db.prepare('SELECT 1 FROM sem_promocao WHERE chave = ?');
  const marcar = db.prepare('UPDATE envios SET status = ?, erro = ?, wa_id = ?, enviado_em = ? WHERE id = ?');
  let rodando = false, parada = false, pausada = false, enviando = false;

  async function processar() {
    if (rodando) return;
    rodando = true;
    try {
      for (let e; !parada && !pausada && (e = proximo.get());) {
        if (!wa.conectado()) { await dormir(espera); continue; }
        if (e.tipo === 'promo' && bloqueado.get(chaveTelefone(e.telefone))) {
          marcar.run('falhou', 'Cliente pediu para não receber promoções', null, null, e.id);
          aoMudar();
          continue;
        }
        marcar.run('enviando', '', null, null, e.id);
        enviando = true;
        aoMudar();
        try {
          const promo = e.promocao_id && db.prepare('SELECT imagem, miniatura FROM promocoes WHERE id = ?').get(e.promocao_id);
          const waId = await wa.enviar({ telefone: e.telefone, texto: e.texto, imagem: promo?.imagem, miniatura: promo?.miniatura });
          if (parada) return;
          marcar.run('enviado', '', waId, Date.now(), e.id);
          if (e.tipo === 'pronto' && e.ticket_id) db.prepare('UPDATE tickets SET avisado_em = ? WHERE id = ?').run(Date.now(), e.ticket_id);
          if (e.tipo === 'entrada' && e.ticket_id) marcarEntrada(db, e.ticket_id, Date.now());
          if (e.tipo === 'lembrete' && e.agendamento_id) db.prepare('UPDATE agendamentos SET lembrado_em = ? WHERE id = ?').run(Date.now(), e.agendamento_id);
        } catch (erro) {
          if (parada) return;
          marcar.run('falhou', erro.message || 'Falha no envio', null, null, e.id);
        } finally { enviando = false; }
        aoMudar();
        if (proximo.get()) await dormir(ritmo[e.tipo] ?? ritmoAviso);
      }
    } finally { rodando = false; }
  }

  return {
    processar,
    pendentes: () => db.prepare("SELECT count(*) n FROM envios WHERE status IN ('fila', 'enviando')").get().n,
    cancelar() {
      const n = db.prepare("UPDATE envios SET status = 'cancelado' WHERE status = 'fila'").run().changes;
      aoMudar();
      return n;
    },
    /** Confirmações do WhatsApp: 0 erro, 3 entregue, 4 lido. */
    confirmar(waId, codigo) {
      const novo = codigo === 0 ? 'falhou' : codigo >= 4 ? 'lido' : codigo === 3 ? 'entregue' : null;
      if (!novo) return;
      const mudou = db.prepare(`UPDATE envios SET status = ?1, erro = CASE WHEN ?1 = 'falhou' THEN 'O WhatsApp recusou a mensagem' ELSE '' END
        WHERE wa_id = ?2 AND status != 'lido'`).run(novo, waId).changes;
      if (mudou && novo === 'falhou') {
        const entrada = db.prepare("SELECT ticket_id FROM envios WHERE wa_id = ? AND tipo = 'entrada'").get(waId);
        if (entrada?.ticket_id) marcarEntrada(db, entrada.ticket_id, null);
        db.prepare("UPDATE tickets SET avisado_em = NULL WHERE id = (SELECT ticket_id FROM envios WHERE wa_id = ? AND tipo = 'pronto')").run(waId);
        db.prepare("UPDATE agendamentos SET lembrado_em = NULL WHERE id = (SELECT agendamento_id FROM envios WHERE wa_id = ? AND tipo = 'lembrete')").run(waId);
      }
      if (mudou) aoMudar();
    },
    parar() { parada = true; },
    /** Não começa outra mensagem e espera a que está saindo, para o resultado dela ficar registrado. */
    async terminar(limite = 6000) {
      pausada = true;
      for (const fim = Date.now() + limite; enviando && Date.now() < fim;) await dormir(50);
      parada = true;
    },
  };
}
