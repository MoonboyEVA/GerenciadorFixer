FERNANDO CELL

INSTALAR EM OUTRO COMPUTADOR
1. Copie esta pasta para o computador da loja (pode deixar a node_modules de fora).
2. Dê dois cliques em INSTALAR.bat. Precisa de internet só nesta hora.
3. Abra pelo atalho "Fernando Cell" na Área de Trabalho.
Não mude a pasta de lugar depois. Se mudar, rode o INSTALAR.bat de novo.

PRIMEIRO USO
- Crie o código de 6 números.
- Em Ajustes, conecte o WhatsApp da loja lendo o QR Code.

ONDE FICAM OS DADOS
Neste computador, em %LOCALAPPDATA%\FernandoCell (cole na barra do Explorador).
Lá também fica a pasta "copias", com uma cópia por dia dos últimos 7 dias de uso.
As fotos e os vídeos dos aparelhos ficam na pasta "anexos".
Os dados não vão junto quando esta pasta do programa é copiada.

CÓPIA NO PENDRIVE
Em Ajustes, Cópia de segurança, escolha um pendrive. Todo dia o app copia os dados e as fotos para ele, sozinho.
Se ficar uma semana sem copiar, a tela inicial avisa. O pendrive tem CPF, telefone e fotos de clientes: guarde com cuidado.

SE O COMPUTADOR QUEBRAR
1. Instale o app no computador novo, abra uma vez e encerre pelo ícone ao lado do relógio.
2. Em %LOCALAPPDATA%\FernandoCell, apague os arquivos fernando-cell.db, fernando-cell.db-wal e fernando-cell.db-shm.
3. Do pendrive, copie para lá o arquivo "dados-..." mais novo com o nome fernando-cell.db, e a pasta "anexos".
4. Abra o app e conecte o WhatsApp de novo pelo QR Code.

CONVERSAS COM CLIENTES
Ao salvar um ticket novo, o cliente recebe a mensagem com os aparelhos e a previsão de cada um.
Quando ele responde, o app apita e mostra um aviso no canto. As respostas ficam na aba Conversas.
O botão "Abrir em janela" solta as conversas em uma janela própria. Fechou a janela, elas voltam para a aba.
Para abrir sempre assim: Ajustes, "Abrir sempre em janela separada".
Só aparecem conversas de clientes da loja. O resto do WhatsApp continua só no celular.
Fotos e áudios do cliente aparecem como aviso: para ver ou ouvir, use o celular.
Em Ajustes dá para desligar o aviso e mudar todos os textos.

ESTOQUE E PROGRAMA ANTIGO (SMB)
No Estoque, Importar traz tudo do SMB: feche o SMB, confira a pasta e clique em Trazer do SMB. Ele não é alterado.
Pode repetir quantas vezes quiser. O que foi vendido, cadastrado ou corrigido aqui continua como está.
Quantidades já mudadas aqui também continuam, a não ser que você marque a opção de trocar.
Cada coisa vai para o seu lugar: produtos no Estoque, vendas de balcão em Vendas, ordens de serviço em Tickets (SMB) e pessoas em Clientes.
Uma cópia em JSON de tudo o que havia no SMB fica em %LOCALAPPDATA%\FernandoCell\smb.

EXPORTAR E IMPORTAR
A planilha abre no Excel. Para importar de volta, salve como CSV.
"Loja inteira" leva estoque, vendas e clientes para outro computador. Lá, importar esse arquivo TROCA os dados de lá.
Antes de importar, uma cópia do banco fica em copias\antes-de-importar.db.

VENDAS
F6 abre uma venda nova e F9 finaliza. O leitor de código de barras funciona no campo de produto.
Cancelar uma venda devolve os produtos ao estoque e tira o valor do Faturamento.

PEÇAS E VALOR NO TICKET
Marque o problema e escreva o modelo: aparecem as telas, baterias ou conectores do estoque que servem, com preço e quantidade.
O valor do serviço é o preço das peças mais a mão de obra, em porcentagem ou em valor fixo. Se escrever outro valor, vale o que foi escrito.
A peça sai do estoque ao salvar o ticket. Excluir um ticket que ainda não foi entregue devolve as peças.

FATURAMENTO
O valor do ticket entra no Faturamento quando o aparelho é marcado como Entregue. Se o cliente pagar antes, registre em Pagamento, na ficha.
Excluir um ticket pago também tira o valor do Faturamento.
Para imprimir: botão Imprimir na ficha do ticket, na venda pronta ou no Histórico. Serve para folha A4 e para papel de cupom.
O endereço e a garantia que saem no papel ficam em Ajustes, Papel impresso.

ALARMES
Agendamentos e entregas tocam no próprio app, mesmo com as notificações do Windows desligadas.
Com a janela do app fechada ou atrás de outra, o aviso aparece no canto da tela, por cima de tudo.
O som toca por até 20 segundos; o aviso fica até alguém clicar em Entendi ou Adiar.
Os sons são arquivos mp3 na pasta "imagen", um para o alarme e um para mensagem nova.
O de mensagem é o que tem "mensagem", "message" ou "ElevenLabs" no nome. Para trocar, troque o arquivo.
O que venceu com o computador desligado, até um dia antes, aparece quando ele liga.

SEMPRE LIGADO
O app abre junto com o Windows e fica no ícone ao lado do relógio. Fechar a janela não encerra.
Para encerrar: botão direito no ícone, Encerrar. Se o programa cair, ele se religa sozinho em segundos.
Para não abrir com o Windows: Ajustes, Computador.

AO DESLIGAR O COMPUTADOR
O app segura o desligamento, confere os dados, faz uma cópia (copias\ultima.db) e libera. Leva poucos segundos.
Se algo não foi salvo, ele continua segurando: clique em Cancelar e abra o app.
"Desligar mesmo assim" pula essa proteção.

ATUALIZAÇÕES
A cada 5 dias o app procura versões novas das bibliotecas, sem abrir janela. Ele testa antes de usar
e volta sozinho para a anterior se der problema. O Node.js não é atualizado por ele: rode de vez em quando
winget upgrade OpenJS.NodeJS.LTS

ESQUECEU O CÓDIGO
Encerre pelo ícone ao lado do relógio, abra o Prompt de Comando nesta pasta e digite:
node server/index.js --redefinir-codigo
Os tickets continuam salvos.
