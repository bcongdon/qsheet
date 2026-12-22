#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
pnpm --dir web install --frozen-lockfile
pnpm --dir web build
if command -v qsheet >/dev/null 2>&1; then
  printf 'qsheet is available on PATH.\n'
else
  printf 'Run node bin/qsheet.mjs, or npm link to add qsheet to PATH.\n'
fi
