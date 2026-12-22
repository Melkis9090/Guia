#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

python3 -m PyInstaller --noconfirm --onefile \
  --name guia-biblioteca \
  --distpath build/worker \
  --workpath build/worker-temp \
  --specpath build \
  backend/worker.py

cargo build --locked --release --features custom-protocol \
  --manifest-path src-tauri/Cargo.toml

mkdir -p dist
cp "${CARGO_TARGET_DIR:-src-tauri/target}/release/caderno-videos" dist/guia
cp build/worker/guia-biblioteca dist/guia-biblioteca
chmod +x dist/guia dist/guia-biblioteca
