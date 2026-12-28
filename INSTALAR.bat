@echo off
title Instalar Fernando Cell
cd /d "%~dp0"
echo.
echo  Preparando o Fernando Cell...
echo.
where node >nul 2>nul
if errorlevel 1 goto semnode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 goto semnode
if exist "%~dp0FernandoCell.exe" start "" /wait "%~dp0FernandoCell.exe" --encerrar
node "%~dp0guardiao\bibliotecas.js" || goto erro
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0guardiao\instalar.ps1" || goto erro
echo.
echo  Pronto! Abra pelo atalho "Fernando Cell" na Area de Trabalho.
echo  Ele tambem abre sozinho quando o Windows ligar.
goto fim
:semnode
echo  Falta o Node.js (versao 22.13 ou mais nova). Tentando instalar...
winget install --id OpenJS.NodeJS.LTS -e
echo.
echo  Quando terminar, feche esta janela e abra o INSTALAR.bat de novo.
echo  Se nao instalou, baixe em https://nodejs.org
goto fim
:erro
echo.
echo  Algo deu errado. Confira a internet e tente de novo.
:fim
echo.
pause
