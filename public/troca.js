import { $, api, avisar, folha, h, perguntar, plural, quando, tentar } from './util.js';

const numero = n => Number(n).toLocaleString('pt-BR');
const opcao = (k, titulo, detalhe) => h`<button type="button" class="item" data-opcao="${k}"><span class="meio quebra"><b>${titulo}</b><small>${detalhe}</small></span></button>`;
const barra = titulo => h`<div class="barra"><span></span><h2>${titulo}</h2><button type="button" class="link forte" data-fechar>Fechar</button></div>`;

export function exportar() {
  const d = folha(h`<div class="miolo">${barra('Exportar')}<div class="conteudo"><div class="grupo">
      ${opcao('planilha', 'Estoque em planilha', 'Abre no Excel. Dá para mudar preços e quantidades lá e importar de volta.')}
      ${opcao('estoque', 'Estoque em JSON', 'Só os produtos.')}
      ${opcao('loja', 'Loja inteira em JSON', 'Estoque, vendas e clientes, para levar a outro computador. Tickets, fotos e conversas não vão.')}</div>
      <p class="nota nota-apos">Os arquivos vão para a pasta Downloads. O da loja tem nome, telefone e CPF de clientes: guarde com cuidado.</p></div></div>`, 'folha baixa');
  d.addEventListener('click', e => {
    const que = e.target.closest('[data-opcao]')?.dataset.opcao;
    if (que) tentar(async () => {
      const { nome, tipo, conteudo } = await api('exportar?que=' + que), a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
      a.download = nome;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      d.close();
      avisar(`${nome} salvo em Downloads`);
    });
  });
}

export function importar(smb, depois) {
  const d = folha(h`<div class="miolo">${barra('Importar')}<div class="conteudo"><p class="erro" role="alert"></p><div class="grupo">
      ${opcao('arquivo', 'De um arquivo', 'Planilha ou JSON exportado pelo app. Antes de gravar, mostra o que vai mudar.')}</div>
      <p class="rotulo">Do programa antigo (SMB)</p><div class="grupo"><label class="item">Pasta<input name="pasta" placeholder="SM, na Área de Trabalho" autocomplete="off" spellcheck="false"></label>
        <label class="item">Trocar também as quantidades já mudadas aqui<input type="checkbox" class="marca" name="trocar"></label>
        <button type="button" class="item" data-opcao="smb"><span class="link" data-rotulo>Trazer do SMB</span></button></div>
      <p class="nota nota-apos">${smb ? `Última vez: ${quando(smb.importado)}. ` : ''}Feche o SMB antes. Ele não é alterado, e o que foi vendido ou cadastrado aqui continua.</p>
      <input type="file" accept=".json,.csv,.txt" hidden></div></div>`, 'folha baixa'), arquivo = $('[type=file]', d), erro = m => { $('.erro', d).textContent = m; };
  let ocupado = false;
  d.addEventListener('cancel', e => { if (ocupado) e.preventDefault(); });
  d.addEventListener('click', async e => {
    const k = e.target.closest('[data-opcao]')?.dataset.opcao;
    if (!k || ocupado) return;
    erro('');
    if (k === 'arquivo') return arquivo.click();
    ocupado = true;
    $('[data-rotulo]', d).textContent = 'Lendo o SMB, leva até um minuto...';
    try {
      const r = await api('smb', { pasta: $('[name=pasta]', d).value, trocarEstoque: $('[name=trocar]', d).checked });
      d.close();
      avisar(`${numero(r.produtos)} produtos, ${numero(r.vendas)} vendas e ${numero(r.clientes)} clientes conferidos${r.estoqueMantido ? '. As quantidades daqui foram mantidas' : ''}`);
      depois();
    } catch (x) { erro(x.message); $('[data-rotulo]', d).textContent = 'Trazer do SMB'; } finally { ocupado = false; }
  });
  arquivo.onchange = async () => {
    const a = arquivo.files[0];
    arquivo.value = '';
    if (!a || ocupado) return;
    ocupado = true;
    try {
      if (/\.xlsx?$/i.test(a.name)) throw new Error('No Excel, salve como CSV antes de importar');
      const bytes = await a.arrayBuffer();
      let texto;
      // O Excel costuma salvar CSV no formato antigo do Windows.
      try { texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { texto = new TextDecoder('windows-1252').decode(bytes); }
      const r = await api('importar', { texto });
      if (r.que === 'estoque' && !r.novos && !r.mudam) throw new Error('O arquivo está igual ao estoque daqui. Nada para mudar.');
      const sim = await perguntar(r.que === 'loja'
        ? { titulo: 'Trocar tudo pelo arquivo?', texto: `Entram ${numero(r.produtos)} produtos, ${numero(r.vendas)} vendas e ${numero(r.clientes)} clientes. Saem os daqui: ${numero(r.saem.produtos)}, ${numero(r.saem.vendas)} e ${numero(r.saem.clientes)}. Uma cópia fica guardada.`, sim: 'Trocar tudo', perigo: true }
        : { titulo: 'Importar estoque?', texto: `${plural(r.novos, 'produto novo', 'produtos novos')} e ${plural(r.mudam, 'mudado', 'mudados')}, ${numero(r.quantidades)} com outra quantidade. ${numero(r.iguais)} iguais.`, sim: 'Importar', focarSim: true });
      if (!sim) return;
      await api('importar', { texto, confirmado: true });
      d.close();
      avisar('Importado');
      depois();
    } catch (x) { erro(x.message); } finally { ocupado = false; }
  };
}
