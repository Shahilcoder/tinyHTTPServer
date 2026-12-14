#!/bin/bash
# Builds tinyhttp (into the repo's build/), runs it on port 8099, records real curl output into src/demo/ep10.json
# (replayed by the episode 10 scene, so the terminal on screen shows genuine responses).
set -euo pipefail

H="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$H"

cmake -S .. -B ../build
cmake --build ../build

# usage (main.c): tinyhttp [port] [doc_root]
../build/tinyhttp 8099 ../public > /dev/null &
SERVER=$!
trap 'kill "$SERVER" 2>/dev/null || true' EXIT

for _ in $(seq 50); do
  curl -s -o /dev/null 127.0.0.1:8099/health && break
  sleep 0.1
done

OUT=$(mktemp)
trap 'kill "$SERVER" 2>/dev/null || true; rm -f "$OUT"' EXIT

# One record per command: the command line exactly as run, then its output without CRs.
run() {
  printf '%s\0' "$*" >> "$OUT"
  "$@" | tr -d '\r' >> "$OUT"
  printf '\0' >> "$OUT"
}

run curl -si 127.0.0.1:8099/
run curl -si 127.0.0.1:8099/health
run curl -si 127.0.0.1:8099/nope
run curl -si --path-as-is 127.0.0.1:8099/../CMakeLists.txt
run curl -si 127.0.0.1:8099/a%00b
run curl -si -X POST 127.0.0.1:8099/

mkdir -p src/demo
python3 - "$OUT" src/demo/ep10.json <<'PY'
import json, sys
parts = open(sys.argv[1], encoding='utf-8').read().split('\0')[:-1]
pairs = [{'cmd': c, 'output': o} for c, o in zip(parts[::2], parts[1::2])]
json.dump(pairs, open(sys.argv[2], 'w'), indent=2)
print(f'wrote {sys.argv[2]}: {len(pairs)} commands')
PY
