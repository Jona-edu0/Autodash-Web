$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$openJarvis = Join-Path $root "backend\openjarvis-runtime"
$python = Join-Path $openJarvis ".venv\Scripts\python.exe"

if (-not (Test-Path $python)) {
  Write-Error "No está instalado el entorno de OpenJarvis. Ejecuta scripts\install-autodash-ai.ps1 después de instalar los requisitos compatibles."
}

Push-Location (Join-Path $root "backend")
try {
  & $python -m autodash_ai
  if ($LASTEXITCODE -ne 0) {
    Write-Error "No se pudo iniciar el backend local de AutoDash AI."
  }
} finally {
  Pop-Location
}
