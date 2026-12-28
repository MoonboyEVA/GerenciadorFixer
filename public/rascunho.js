import { $, api, avisar } from './util.js';

/**
 * Guarda no computador o que está sendo digitado, enquanto é digitado. Se a folha fechar sem salvar,
 * oferece voltar; se o app ou o computador cair, a próxima entrada pergunta se quer continuar.
 */
export function rascunho(d, tipo, nome, ler, reabrir, recuperado = false) {
  const agora = () => JSON.stringify(ler()), inicial = recuperado ? '' : agora(); // recuperado: já nasce com algo a perder
  let guardado = agora(), espera, salvo = false, envio = Promise.resolve();
  const mandar = dados => { envio = envio.then(() => api('rascunhos', { tipo, dados }, 'PUT')).catch(() => {}); };
  const guardar = () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      const t = agora();
      if (salvo || t === guardado) return;
      guardado = t;
      mandar(t === inicial ? null : JSON.parse(t));
    }, 300);
  };
  d.addEventListener('input', guardar);
  d.addEventListener('click', guardar);
  d.addEventListener('close', () => {
    clearTimeout(espera);
    const t = agora();
    if (salvo || t === inicial) return mandar(null);
    // Bloqueou a tela com a folha aberta: o rascunho fica para depois do código.
    if ($('#app').hidden) return mandar(JSON.parse(t));
    mandar(null);
    avisar(`${nome} não foi salvo`, false, { texto: 'Continuar', fn: () => reabrir({ ...JSON.parse(t), recuperado: true }) });
  });
  return { salvo() { salvo = true; } };
}
