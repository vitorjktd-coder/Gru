#!/usr/bin/env bash
# Build the static site into dist/ and serve it in the foreground.
set -euo pipefail
cd "$(dirname "$0")"

PROJECT_DIR="$(pwd -P)"
PORT="${PORT:-3000}"
WEB_DIR="${OPENCODE_WEB_DIR:-${RUNNER_TEMP:-/tmp}/omgithub-web}"
DIST_DIR="$PROJECT_DIR/dist"

timed() {
  local label="$1"
  shift
  echo "==> $label" >&2
  /usr/bin/time -p "$@"
}

timed "create worker metadata directory" mkdir -p "$WEB_DIR"

# The game is dependency-free at runtime. Dependencies only power the optional
# mocap build tooling, so a registry hiccup must not block the preview.
if [[ -f package.json ]]; then
  if ! timed "install dependencies" npm install --no-audit --no-fund --prefer-offline --no-progress; then
    echo "npm install failed; continuing with the dependency-free static build." >&2
  fi
fi

needs_build=false
if [[ ! -f "$DIST_DIR/index.html" || ! -f "$DIST_DIR/.build-stamp" ]]; then
  needs_build=true
elif [[ -n "$(timed "check source freshness" find index.html src public -newer "$DIST_DIR/.build-stamp" -print -quit)" ]]; then
  needs_build=true
fi

if [[ "$needs_build" == true ]]; then
  timed "clear previous build" rm -rf "$DIST_DIR"
  timed "create build directory" mkdir -p "$DIST_DIR"
  timed "copy static assets" cp -a index.html src public "$DIST_DIR"/
  timed "stamp build" touch "$DIST_DIR/.build-stamp"
else
  echo "Static build is up to date: $DIST_DIR" >&2
fi

# Publish the absolute static directory for the controller before listening.
timed "write deployment output" node --input-type=module -e '
import { writeFileSync, renameSync } from "node:fs";
const [out, project, directory] = process.argv.slice(1);
const temp = `${out}.${process.pid}.tmp`;
writeFileSync(temp, JSON.stringify({ project, directory }) + "\n");
renameSync(temp, out);
' "$WEB_DIR/deployment-output.json" "$PROJECT_DIR" "$DIST_DIR"

echo "Serving $DIST_DIR on 0.0.0.0:$PORT" >&2
exec /usr/bin/time -p python3 -m http.server "$PORT" --directory "$DIST_DIR" --bind 0.0.0.0
