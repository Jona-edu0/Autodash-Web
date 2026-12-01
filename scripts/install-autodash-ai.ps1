$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$backend = Join-Path $root "backend"
$openJarvis = Join-Path $backend "openjarvis-runtime"
$missing = [System.Collections.Generic.List[string]]::new()

foreach ($command in @("py", "uv", "git", "rustc", "cargo", "node", "npm")) {
  if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
    $missing.Add($command)
  }
}

$pythonSelector = $null
if (Get-Command py -ErrorAction SilentlyContinue) {
  $pythonRuntimes = (& py -0p 2>$null) -join "`n"
  if ($LASTEXITCODE -eq 0) {
    foreach ($version in @("3.13", "3.12", "3.11")) {
      if ($pythonRuntimes -match [regex]::Escape($version)) {
        $pythonSelector = $version
        break
      }
    }
  }
}
if (-not $pythonSelector) {
  $missing.Add("Python 3.11, 3.12 o 3.13")
}

if (Get-Command node -ErrorAction SilentlyContinue) {
  $nodeVersion = [version]((node --version).TrimStart("v"))
  $supportedNode = $nodeVersion.Major -ge 22 -or (
    $nodeVersion.Major -eq 20 -and $nodeVersion -ge [version]"20.19"
  )
  if (-not $supportedNode) {
    $missing.Add("Node.js 22.12+ (o 20.19+)")
  }
}

if ($missing.Count -gt 0) {
  Write-Error "Missing compatible prerequisites: $($missing -join ', '). No dependencies were installed. OpenJarvis requires Python 3.11 through 3.13 and stable Rust; see AUTODASH_AI_INSTALLATION.md."
}

if (Test-Path $openJarvis) {
  if (-not (Test-Path (Join-Path $openJarvis "pyproject.toml"))) {
    Write-Error "Existe backend\openjarvis-runtime, pero no parece un checkout válido. No se modificó ni eliminó."
  }
} else {
  git clone --depth 1 https://github.com/open-jarvis/OpenJarvis.git $openJarvis
  if ($LASTEXITCODE -ne 0) {
    Write-Error "No se pudo clonar el repositorio oficial de OpenJarvis."
  }
}

Push-Location $root
try {
  npm install
  if ($LASTEXITCODE -ne 0) {
    Write-Error "npm install falló para AutoDash Web."
  }
} finally {
  Pop-Location
}

Push-Location $openJarvis
try {
  uv sync --python $pythonSelector --extra inference-google --extra server
  if ($LASTEXITCODE -ne 0) {
    Write-Error "uv sync falló al instalar las dependencias oficiales de OpenJarvis."
  }
  $nativeManifest = Join-Path $openJarvis "rust\crates\openjarvis-python\Cargo.toml"
  uv run --python $pythonSelector maturin develop -m $nativeManifest
  if ($LASTEXITCODE -ne 0) {
    Write-Error "No se pudo compilar la extensión nativa documentada de OpenJarvis."
  }
} finally {
  Pop-Location
}

$runtimePython = Join-Path $openJarvis ".venv\Scripts\python.exe"
uv pip install --python $runtimePython -r (Join-Path $backend "requirements.txt")
if ($LASTEXITCODE -ne 0) {
  Write-Error "No se pudieron instalar las dependencias del adaptador local."
}

$env:PYTHONPATH = $backend
& $runtimePython -m unittest discover -s (Join-Path $backend "tests") -v
if ($LASTEXITCODE -ne 0) {
  Write-Error "Las pruebas del adaptador local no pasaron."
}

if (-not (Test-Path (Join-Path $root ".env"))) {
  Write-Host "Copia .env.example a .env y agrega GOOGLE_API_KEY en ese archivo local antes de usar Gemini."
} else {
  Write-Host "Se conservó el archivo .env existente. No se sobrescribió."
}

Write-Host "Instalación completada. Inicia los servicios con scripts\start-autodash.ps1."
