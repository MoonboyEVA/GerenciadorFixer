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
As fotos e os vídeos dos aparelhos ficam na pasta "anexos". Eles NÃO entram na cópia diária.
Os dados não vão junto quando esta pasta do programa é copiada.
Para se proteger de defeito no computador, encerre o app e copie as pastas "copias" e "anexos" para um pendrive de vez em quando.
Elas têm CPF, telefone e fotos de clientes: guarde com cuidado.

CONVERSAS COM CLIENTES
Ao salvar um ticket novo, o cliente recebe a mensagem com os aparelhos e a previsão de cada um.
Quando ele responde, o app apita e mostra um aviso no canto. As respostas ficam na aba Conversas.
Só aparecem conversas de clientes da loja. O resto do WhatsApp continua só no celular.
Fotos e áudios do cliente aparecem como aviso: para ver ou ouvir, use o celular.
Em Ajustes dá para desligar o aviso e mudar todos os textos.

FATURAMENTO
O valor do ticket entra no Faturamento quando o aparelho é marcado como Entregue. Se o cliente pagar antes, registre em Pagamento, na ficha.
Excluir um ticket pago também tira o valor do Faturamento.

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
