// Regras puras: telefone, CPF e montagem de mensagens.

export const STATUS = ['fila', 'conserto', 'pronto', 'entregue'];

export const MODELOS_PADRAO = {
  prontoComNome: 'Olá, {nome}! Tudo bem? Passando para avisar que o seu {aparelho} já está pronto e pode ser retirado aqui na Fernando Cell.',
  prontoSemNome: 'Olá! Tudo bem? Passando para avisar que o seu {aparelho} já está pronto e pode ser retirado aqui na Fernando Cell.',
  entrada: 'Olá, {nome}! Tudo bem? Já está com a gente aqui na Fernando Cell:\n\n{aparelhos}\n\nAvisamos por aqui quando estiver pronto. Caso tenha alguma dúvida, é só chamar a gente por aqui.',
  previsao: 'Olá, {nome}! Passando para atualizar sobre o conserto do seu {aparelho}: a nova previsão é {prazo}. Caso tenha alguma dúvida, é só chamar a gente por aqui.',
  lembrete: 'Olá, {nome}! Lembrete do seu horário na Fernando Cell: {prazo}. Se precisar remarcar, é só responder aqui.',
};

/** Textos editáveis em Ajustes que precisam dizer a data. */
export const COM_PRAZO = ['previsao', 'lembrete'];

export const RODAPE_PROMO = 'Para não receber mais promoções, responda SAIR.';

export const limpar = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const soDigitos = v => String(v ?? '').replace(/\D/g, '');

/** Devolve o número só com dígitos e DDI, ou null se não parecer telefone. */
export function normalizarTelefone(valor) {
  const internacional = String(valor ?? '').trim().startsWith('+');
  let d = soDigitos(valor);
  if (internacional && !d.startsWith('55')) return d.length >= 8 && d.length <= 15 ? d : null;
  if (!internacional) {
    const semZero = d.replace(/^0+/, '');
    if (/^\d{2}[6-9]\d{7}$/.test(semZero)) {
      // Celular digitado sem o nono dígito. Com zero na frente é DDD errado, e adivinhar mandaria para outra pessoa.
      if (semZero !== d) return null;
      d = d.slice(0, 2) + '9' + d.slice(2);
    } else d = semZero;
  }
  if (d.length === 10 || d.length === 11) d = '55' + d;
  if (!/^55[1-9]\d(9\d{8}|[2-9]\d{7})$/.test(d)) return null;
  return d;
}

/**
 * Chave de comparação. O WhatsApp guarda alguns números brasileiros sem o nono
 * dígito, então 55 11 98888-7777 e 55 11 8888-7777 precisam ser o mesmo contato.
 */
export function chaveTelefone(telefone) {
  const d = soDigitos(telefone);
  return /^55\d{2}9\d{8}$/.test(d) ? d.slice(0, 4) + d.slice(5) : d;
}

/** As duas formas em que o mesmo celular brasileiro pode estar guardado: com e sem o nono dígito. */
export function variantesTelefone(telefone) {
  const c = chaveTelefone(telefone);
  return [c, /^55\d{10}$/.test(c) ? c.slice(0, 4) + '9' + c.slice(4) : c];
}

export function cpfValido(valor) {
  const d = soDigitos(valor);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const digito = n => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += d[i] * (n + 1 - i);
    return ((soma * 10) % 11) % 10;
  };
  return digito(9) === +d[9] && digito(10) === +d[10];
}

/** "hoje, às 18:00", "amanhã, às 10:00" ou "sexta-feira, 02/01, às 10:00". */
export function frasePrazo(ms, agora = Date.now()) {
  const d = new Date(ms), dia = x => new Date(x).setHours(0, 0, 0, 0);
  const falta = Math.round((dia(ms) - dia(agora)) / 864e5);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const data = falta === 0 ? 'hoje' : falta === 1 ? 'amanhã'
    : `${d.toLocaleDateString('pt-BR', { weekday: 'long' })}, ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`;
  return `${data}, às ${hora}`;
}

/** "1.250,50", "R$ 80" ou "80.5" em centavos. Vazio = null; texto que não é valor = undefined. */
export function lerValor(v) {
  let t = String(v ?? '').replace(/R\$|\s/g, '').replace(/,$/, '');
  if (!t) return null;
  if (t.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  return /^\d{1,7}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : undefined;
}

/** Troca {nome}, {aparelho} e {prazo}. Sem nome, some com o campo e com a vírgula que sobraria. */
export function preencher(modelo, { nome, aparelho, prazo } = {}) {
  let t = String(modelo);
  if (nome) t = t.replace(/\{nome\}/g, () => nome);
  else {
    t = t.replace(/,?[ \t]*\{nome\}/g, '').replace(/^[\s,!.;:-]+/, '');
    t = t.charAt(0).toUpperCase() + t.slice(1);
  }
  return t.replace(/\{aparelho\}/g, () => aparelho || 'aparelho').replace(/\{prazo\}/g, () => prazo ?? '').trim();
}

/** "iPhone 13", "iPhone 13 e Moto G" ou "iPhone 13, Moto G e Galaxy A54". */
export const juntar = nomes => nomes.length > 1 ? nomes.slice(0, -1).join(', ') + ' e ' + nomes.at(-1) : nomes[0] ?? '';

/** Uma linha por aparelho, cada um com a sua previsão. */
export function mensagemEntrada(modelo, { nome, aparelhos }) {
  const lista = aparelhos.map(a => `• ${a.modelo || 'aparelho'}, previsão: ${a.previsao ? frasePrazo(a.previsao) : 'a confirmar'}`).join('\n');
  return preencher(modelo, { nome }).replace(/\{aparelhos\}/g, () => lista);
}

export function mensagemPronto(modelos, { nome, aparelho }) {
  return preencher(nome ? modelos.prontoComNome : modelos.prontoSemNome, { nome, aparelho });
}

export const mensagemPromo = (texto, nome) => `${preencher(texto, { nome })}\n\n${RODAPE_PROMO}`;
