@echo off
title Importar do SMB para o Fernando Cell
echo.
echo  Trazendo estoque, vendas e clientes do SMB. Feche o SMB antes.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0guardiao\smb\exportar.ps1" "%~1" || goto erro
echo.
echo  Pronto! Encerre o Fernando Cell pelo icone ao lado do relogio e abra de novo.
echo  O estoque e as vendas entram na hora em que ele abrir.
goto fim
:erro
echo.
echo  Nada foi importado.
:fim
echo.
pause
