$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$backendPython = Join-Path $root "backend\openjarvis-runtime\.venv\Scripts\python.exe"
$vite = Join-Path $root "node_modules\vite"

if (-not (Test-Path $backendPython)) {
  Write-Error "Falta el entorno Python. Ejecuta scripts\install-autodash-ai.ps1 después de instalar los requisitos compatibles."
}
if (-not (Test-Path $vite)) {
  Write-Error "Faltan las dependencias de Vite. Ejecuta scripts\install-autodash-ai.ps1."
}

$shell = Get-Command pwsh -ErrorAction SilentlyContinue
if (-not $shell) {
  $shell = Get-Command powershell -ErrorAction SilentlyContinue
}
if (-not $shell) {
  Write-Error "No se encontró PowerShell para abrir las dos consolas locales."
}

$backendScript = Join-Path $PSScriptRoot "start-autodash-ai-backend.ps1"
$frontendScript = Join-Path $PSScriptRoot "start-autodash-frontend.ps1"
Start-Process -FilePath $shell.Source -WorkingDirectory $root -ArgumentList @("-NoExit", "-File", "`"$backendScript`"")
Start-Process -FilePath $shell.Source -WorkingDirectory $root -ArgumentList @("-NoExit", "-File", "`"$frontendScript`"")
Write-Host "Servicios iniciados en consolas separadas. Backend: http://127.0.0.1:8001 · Frontend: https://localhost:5173/Autodash-Web/"
Write-Host "El backend está ligado exclusivamente a localhost; no se publica ni se expone a la red."
