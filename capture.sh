#!/usr/bin/env bash
# Capture desktop and mobile screenshots of the running preview.
set -euo pipefail
cd "$(dirname "$0")"

: "${CAPTURE_URL:?Set CAPTURE_URL to the preview URL.}"
: "${CAPTURE_DIR:?Set CAPTURE_DIR to an output directory outside the project.}"

PROJECT_DIR="$(pwd -P)"
CAPTURE_DIR="$(realpath -m "$CAPTURE_DIR")"
case "$CAPTURE_DIR" in
  "$PROJECT_DIR"|"$PROJECT_DIR"/*)
    echo "CAPTURE_DIR must be outside the project source: $CAPTURE_DIR" >&2
    exit 1
    ;;
esac

timed() {
  local label="$1"
  shift
  echo "==> $label" >&2
  /usr/bin/time -p "$@"
}

runtime="$HOME/.local/share/omgithub-playwright"
for required in \
  "$runtime/linux.json" \
  "$runtime/display" \
  "$runtime/playwright-cli" \
  "$runtime/node_modules/playwright/package.json"; do
  if ! timed "verify browser runtime: ${required##*/}" test -e "$required"; then
    echo "Browser capture runtime is incomplete (missing $required)." >&2
    exit 75
  fi
done

timed "create capture directory" mkdir -p "$CAPTURE_DIR"

export CAPTURE_URL CAPTURE_DIR
export CAPTURE_READY_SELECTOR="${CAPTURE_READY_SELECTOR:-#title}"
export CAPTURE_AUTO_START="${CAPTURE_AUTO_START:-false}"
export CAPTURE_STRICT="${CAPTURE_STRICT:-1}"

set +e
timed "capture desktop and mobile screenshots" node "${RUNTIME_DIR:?}/scripts/default-capture.mjs"
status=$?
set -e

case "$status" in
  0) ;;
  75) echo "Capture hit a temporary browser or navigation failure." >&2; exit 75 ;;
  *) echo "Capture failed with exit code $status (script or rendering defect)." >&2; exit 1 ;;
esac

for view in desktop mobile; do
  file="$CAPTURE_DIR/final-$view.png"
  if ! timed "verify $view capture" test -s "$file"; then
    echo "Missing or empty capture: $file" >&2
    exit 1
  fi
done

echo "Captured desktop and mobile screenshots in $CAPTURE_DIR" >&2
