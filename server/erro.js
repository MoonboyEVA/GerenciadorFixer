/** Erro com mensagem feita para aparecer na tela. */
export class Erro extends Error { constructor(status, msg) { super(msg); this.status = status; } }
