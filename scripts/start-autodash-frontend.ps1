$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

if (-not (Test-Path (Join-Path $root "node_modules\vite"))) {
  Write-Error "Faltan las dependencias de Vite. Ejecuta scripts\install-autodash-ai.ps1."
}

Push-Location $root
try {
  npm run dev -- --host 127.0.0.1
  if ($LASTEXITCODE -ne 0) {
    Write-Error "No se pudo iniciar Vite."
  }
} finally {
  Pop-Location
}
