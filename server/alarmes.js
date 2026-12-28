import { gravarConfig, lerConfig } from './banco.js';
import { frasePrazo } from './regras.js';

const MIN = 60_000, DIA = 864e5;
const PADRAO = { ligado: true, agenda: 10, entrega: 60 };

/**
 * Alarmes de agendamentos e entregas. Primeiro tenta o aviso dentro do app; se ninguém confirmar que ele
 * apareceu (janela fechada, minimizada ou coberta), pede o aviso de fora, que fica por cima de tudo.
 */
export function criarAlarmes({ db, aoTocar, aoTocarFora = () => {}, aoParar = () => {}, graca = 1500, passo = 20_000 }) {
  const guardado = lerConfig(db, 'alarmes_estado') ?? {};
  // O que venceu com o computador desligado (até um dia atrás) toca assim que ele liga.
  let vistoAte = Math.max(guardado.vistoAte ?? Date.now(), Date.now() - DIA);
  let adiados = guardado.adiados ?? [], tocados = guardado.tocados ?? [], tocando = [], teste = null, proximo = Infinity, relogio = null, espera = null;

  const config = () => ({ ...PADRAO, ...lerConfig(db, 'alarmes') });
  const guardar = () => gravarConfig(db, 'alarmes_estado', { vistoAte, adiados, tocados });

  /** Um alarme por compromisso. Se a antecedência já tinha passado, toca na hora marcada. */
  function lista(desde = Date.now()) {
    const c = config(), r = [];
    if (c.ligado) {
      const por = (id, evento, antes, tipo, texto) => {
        if (tocados.some(x => x.id === id && x.evento === evento)) return;
        let quando = evento - antes * MIN;
        if (quando <= desde) quando = evento;
        if (quando > desde) r.push({ id, quando, evento, tipo, texto });
      };
      for (const a of db.prepare("SELECT id, inicio, nome, modelo, servico FROM agendamentos WHERE status = 'marcado' AND inicio > ? ORDER BY inicio LIMIT 200").all(desde))
        por('a' + a.id, a.inicio, c.agenda, 'Agendamento', [a.nome, a.modelo, a.servico].filter(Boolean).join(' · '));
      for (const t of db.prepare("SELECT id, previsao, nome, modelo FROM tickets WHERE previsao > ? AND status IN ('fila', 'conserto') ORDER BY previsao LIMIT 200").all(desde))
        por('t' + t.id, t.previsao, c.entrega, 'Entrega', `${t.modelo} · ${t.nome}`);
    }
    if (teste && teste.quando > desde) r.push(teste);
    return r.sort((a, b) => a.quando - b.quando);
  }

  const descrever = a => ({ id: a.id, texto: a.texto, titulo: a.id === 'teste' ? a.tipo : `${a.evento < Date.now() - MIN ? 'Passou da hora: ' : ''}${a.tipo} ${frasePrazo(a.evento)}` });

  function tocar(novos) {
    tocando = [...tocando.filter(a => !novos.some(n => n.id === a.id)), ...novos];
    aoTocar();
    clearTimeout(espera);
    espera = setTimeout(() => {
      if (!tocando.length) return;
      const d = tocando.map(descrever);
      aoTocarFora(d[0].titulo, d.length === 1 ? d[0].texto : `${d[0].texto}\ne mais ${d.length - 1}`);
    }, graca);
  }

  function conferir() {
    const t = Date.now();
    if (t >= proximo) {
      const novos = [...lista(vistoAte).filter(a => a.quando <= t), ...adiados.filter(a => a.quando <= t)];
      adiados = adiados.filter(a => a.quando > t);
      tocados = [...tocados.filter(x => x.evento > t - 2 * DIA), ...novos.filter(a => a.id !== 'teste').map(({ id, evento }) => ({ id, evento }))];
      vistoAte = t;
      guardar();
      if (novos.length) tocar(novos);
    }
    armar();
  }

  /** Passos curtos: um temporizador longo atrasaria se o computador suspendesse no meio. A espera não consulta o banco. */
  function agendarPasso() {
    clearTimeout(relogio);
    if (proximo === Infinity) return;
    relogio = setTimeout(() => Date.now() >= proximo ? conferir() : agendarPasso(), Math.min(passo, Math.max(0, proximo - Date.now())));
    relogio.unref?.();
  }
  function armar() {
    proximo = Math.min(lista(vistoAte)[0]?.quando ?? Infinity, ...adiados.map(a => a.quando));
    agendarPasso();
  }

  const calar = () => { clearTimeout(espera); tocando = []; aoTocar(); aoParar(); };

  return {
    lista,
    iniciar() { guardar(); conferir(); },
    /** Algo mudou na agenda ou nos tickets: daqui para a frente vale a lista nova. */
    sincronizar() { conferir(); vistoAte = Date.now(); guardar(); armar(); },
    estado: () => ({ config: config(), marcados: lista().filter(a => a.id !== 'teste').length, tocando: tocando.map(descrever) }),
    configurar(c) {
      const minutos = v => Number.isInteger(v) && v >= 0 && v <= 2880 ? v : 0;
      gravarConfig(db, 'alarmes', { ligado: !!c.ligado, agenda: minutos(c.agenda), entrega: minutos(c.entrega) });
      this.sincronizar();
    },
    testar(em = 5000) {
      teste = { id: 'teste', quando: Date.now() + em, evento: Date.now() + em, tipo: 'Teste do alarme', texto: 'É assim que o Fernando Cell vai lembrar você.' };
      armar();
    },
    mostrado() { clearTimeout(espera); aoParar(); },
    entendi: calar,
    adiar(minutos = 10) {
      adiados = [...adiados, ...tocando.map(a => ({ ...a, quando: Date.now() + minutos * MIN }))];
      guardar(); calar(); armar();
    },
    encerrar() { clearTimeout(relogio); clearTimeout(espera); proximo = Infinity; guardar(); },
  };
}
