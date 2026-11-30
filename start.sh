#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

printf '%s\n' '+ npm --prefix web ci'
npm --prefix web ci
printf '%s\n' '+ npm --prefix web run build'
npm --prefix web run build
printf '%s\n' '主页 http://localhost:8080'
printf '%s\n' '+ exec go run .'
exec go run .
