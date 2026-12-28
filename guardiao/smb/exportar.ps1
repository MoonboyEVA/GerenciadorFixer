param([string]$Pasta)
$ErrorActionPreference = 'Stop'
if ($env:FERNANDO_APP) { [Console]::OutputEncoding = [Text.Encoding]::UTF8 }
$dados = if ($env:FERNANDO_DADOS) { $env:FERNANDO_DADOS } else { Join-Path $env:LOCALAPPDATA 'FernandoCell' }
if (-not $Pasta) {
  $Pasta = Join-Path ([Environment]::GetFolderPath('Desktop')) 'SM'
  if (-not (Test-Path -LiteralPath $Pasta)) { Write-Host $(if ($env:FERNANDO_APP) { 'Escreva o caminho da pasta do SMB.' } else { ' Arraste a pasta do SMB para cima do IMPORTAR-SMB.bat.' }); exit 1 }
}
$programa = Get-ChildItem -LiteralPath $Pasta -Filter 'SMB v*.accdb' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $programa) { Write-Host " Não achei o SMB em $Pasta"; exit 1 }

$copia = Join-Path $env:TEMP ('smb-' + [guid]::NewGuid().ToString('N') + '.accdb')
$sai = 1
try {
  Write-Host " Lendo $($programa.Name). O SMB não é alterado."
  Copy-Item -LiteralPath $programa.FullName -Destination $copia
  Add-Type -Path (Join-Path $PSScriptRoot 'Exportar.cs') -ReferencedAssemblies System.Data, System.Xml
  Write-Host (' ' + [Exportar]::Rodar($copia, (Join-Path $dados 'smb')))
  $sai = 0
} catch {
  $e = $_.Exception; while ($e.InnerException -and $e.Message -ne 'SEM_MOTOR') { $e = $e.InnerException }
  $outro = Join-Path $env:WINDIR 'SysWOW64\WindowsPowerShell\v1.0\powershell.exe'
  # O Access instalado pode ser de 32 bits: tenta de novo por ele.
  if ($e.Message -eq 'SEM_MOTOR' -and [IntPtr]::Size -eq 8 -and (Test-Path $outro)) {
    & $outro -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath $Pasta; $sai = $LASTEXITCODE
  } elseif ($e.Message -eq 'SEM_MOTOR') { Write-Host ' Falta o Microsoft Access neste computador.' }
  elseif ($e.Message -match 'em uso|already in use|exclusiv') { Write-Host ' O SMB está aberto. Feche ele e tente de novo.' }
  else { Write-Host " Não deu para ler: $($e.Message)"; Write-Host ' Abra o SMB desta pasta, entre com o seu usuário, feche e tente de novo.' }
} finally { Remove-Item -LiteralPath $copia -Force -ErrorAction SilentlyContinue }
exit $sai
