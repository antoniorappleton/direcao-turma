# Gera app/assets/guia-professores-direcao-turma.pdf a partir de
# docs/guia-professores.html (o PDF descarregado no botão "Guia do professor"
# de login.html). Usa o Microsoft Edge em modo headless, já instalado no
# Windows. Correr de novo sempre que o guia for alterado:
#   powershell -ExecutionPolicy Bypass -File scripts/gerar_guia_pdf.ps1

$ErrorActionPreference = "Stop"
$raiz = Split-Path -Parent $PSScriptRoot
$origem = Join-Path $raiz "docs\guia-professores.html"
$destino = Join-Path $raiz "app\assets\guia-professores-direcao-turma.pdf"

$edge = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw "Microsoft Edge não encontrado." }

$perfil = Join-Path $env:TEMP "guia-pdf-edge"
$url = ([System.Uri](Resolve-Path $origem).Path).AbsoluteUri

& $edge --headless=new --disable-gpu --no-pdf-header-footer --user-data-dir="$perfil" `
  --print-to-pdf="$destino" $url | Out-Null

# O Edge devolve antes de acabar de escrever o ficheiro.
$limite = (Get-Date).AddSeconds(30)
while (-not (Test-Path $destino) -and (Get-Date) -lt $limite) { Start-Sleep -Milliseconds 300 }
if (-not (Test-Path $destino)) { throw "O PDF não foi gerado." }
Write-Host "PDF gerado: $destino ($([math]::Round((Get-Item $destino).Length / 1KB)) KB)"
