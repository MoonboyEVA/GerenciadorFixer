# Compila o guardiao, cria o atalho e liga o inicio com o Windows. Tudo na area do usuario, sem administrador.
$ErrorActionPreference = 'Stop'
$pasta = Split-Path $PSScriptRoot
$exe = Join-Path $pasta 'FernandoCell.exe'
if (Test-Path $exe) { Start-Process $exe '--encerrar' -Wait }
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
$ok = $false
if (Test-Path $csc) {
  & $csc /nologo /target:winexe /platform:anycpu /optimize+ /codepage:65001 "/win32icon:$(Join-Path $pasta 'public\icone.ico')" "/out:$exe" /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll (Join-Path $PSScriptRoot 'Guardiao.cs')
  $ok = $LASTEXITCODE -eq 0
}
$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Fernando Cell.lnk'))
if ($ok) { $s.TargetPath = $exe; $s.Arguments = ''; $s.WindowStyle = 1 }
else {
  Write-Host ' Aviso: nao consegui criar o guardiao. O app abre, mas sem alarme com a janela fechada e sem conferir no desligamento.'
  $s.TargetPath = (Get-Command node.exe).Source; $s.Arguments = '"' + (Join-Path $pasta 'abrir.js') + '"'; $s.WindowStyle = 7
}
$s.WorkingDirectory = $pasta
$s.IconLocation = Join-Path $pasta 'public\icone.ico'
$s.Save()
if ($ok) { Set-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' 'FernandoCell' "`"$exe`"" }
