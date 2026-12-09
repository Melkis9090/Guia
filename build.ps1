param([string]$Python = "python")
$ErrorActionPreference = "Stop"
Push-Location $PSScriptRoot
try {
    & $Python -m PyInstaller --noconfirm --onefile --name guia-biblioteca --distpath build\worker --workpath build\worker-temp --specpath build backend\worker.py
    if ($LASTEXITCODE -ne 0) { throw "Falha ao empacotar o serviço da biblioteca." }
    cargo build --locked --release --features custom-protocol --manifest-path src-tauri\Cargo.toml
    if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar o aplicativo." }
    New-Item -ItemType Directory -Force dist | Out-Null
    Copy-Item -LiteralPath src-tauri\target\release\caderno-videos.exe -Destination 'dist\Guia.exe' -Force
    Copy-Item -LiteralPath build\worker\guia-biblioteca.exe -Destination dist -Force
} finally {
    Pop-Location
}
