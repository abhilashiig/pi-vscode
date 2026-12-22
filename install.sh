#!/usr/bin/env sh
# One-line installer for pi-vscode (Pi Coding Agent for VS Code)
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/abhilashiig/pi-vscode/main/install.sh | sh
#
# Options (pass via `| sh -s -- <args>` or env vars):
#   --editor <cli>    VS Code CLI binary (code, code-insiders, cursor, codium). Env: PI_VSCODE_CLI
#   --from-source     Build VSIX from source instead of downloading a GitHub Release
#   --ref <ref>       Git branch/tag when building from source (default: main). Env: PI_VSCODE_REF

set -eu

REPO="abhilashiig/pi-vscode"
REPO_URL="https://github.com/${REPO}.git"
REF="${PI_VSCODE_REF:-main}"
EDITOR_CLI="${PI_VSCODE_CLI:-}"
FROM_SOURCE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --editor)
      EDITOR_CLI="$2"
      shift 2
      ;;
    --from-source)
      FROM_SOURCE=1
      shift
      ;;
    --ref)
      REF="$2"
      shift 2
      ;;
    -h|--help)
      sed -n '2,12p' "$0" 2>/dev/null || echo "Usage: curl -fsSL https://raw.githubusercontent.com/${REPO}/main/install.sh | sh"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

log() {
  printf '[pi-vscode] %s\n' "$*"
}

fail() {
  printf '[pi-vscode] Error: %s\n' "$*" >&2
  exit 1
}

find_editor_cli() {
  if [ -n "$EDITOR_CLI" ]; then
    command -v "$EDITOR_CLI" >/dev/null 2>&1 || [ -x "$EDITOR_CLI" ] || fail "Specified editor CLI not found: $EDITOR_CLI"
    printf '%s\n' "$EDITOR_CLI"
    return
  fi

  for candidate in code code-insiders cursor codium; do
    if command -v "$candidate" >/dev/null 2>&1; then
      printf '%s\n' "$candidate"
      return
    fi
  done

  # macOS default Visual Studio Code app bundle fallback
  MAC_CODE="/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"
  if [ -x "$MAC_CODE" ]; then
    printf '%s\n' "$MAC_CODE"
    return
  fi

  fail "VS Code CLI ('code') not found. In VS Code run 'Shell Command: Install code command in PATH', or pass --editor <path>."
}

CLI_BIN="$(find_editor_cli)"
TMP_DIR="$(mktemp -d 2>/dev/null || mktemp -d -t pi-vscode)"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT INT TERM

VSIX_PATH=""

if [ "$FROM_SOURCE" -eq 0 ] && command -v curl >/dev/null 2>&1; then
  log "Checking latest GitHub Release for ${REPO}..."
  RELEASE_URL="$(curl -fsSL "https://api.github.com/repos/${REPO}/releases/latest" 2>/dev/null \
    | grep -Eo 'https://[^"]+\.vsix' \
    | head -n 1 || true)"

  if [ -n "$RELEASE_URL" ]; then
    VSIX_PATH="${TMP_DIR}/pi-vscode.vsix"
    log "Downloading ${RELEASE_URL}..."
    if ! curl -fsSL "$RELEASE_URL" -o "$VSIX_PATH"; then
      log "Release download failed; falling back to source build."
      VSIX_PATH=""
    fi
  fi
fi

if [ -z "$VSIX_PATH" ]; then
  command -v git >/dev/null 2>&1 || fail "git is required to build from source."
  command -v node >/dev/null 2>&1 || fail "Node.js (>= 22.19) is required to build from source."
  command -v npm >/dev/null 2>&1 || fail "npm is required to build from source."

  SRC_DIR="${TMP_DIR}/repo"
  log "Cloning ${REPO_URL} (ref: ${REF})..."
  git clone --depth 1 --branch "$REF" "$REPO_URL" "$SRC_DIR"

  log "Installing extension dependencies..."
  (cd "$SRC_DIR" && npm install --ignore-scripts --no-audit --no-fund)

  log "Installing webview dependencies..."
  (cd "$SRC_DIR/webview-ui" && npm install --no-audit --no-fund)

  log "Building and packaging VSIX..."
  (cd "$SRC_DIR" && npm run package)

  VSIX_PATH="$(ls -1 "$SRC_DIR"/*.vsix 2>/dev/null | head -n 1 || true)"
  [ -n "$VSIX_PATH" ] || fail "Failed to locate packaged .vsix file."
fi

log "Installing extension into ${CLI_BIN}..."
"$CLI_BIN" --install-extension "$VSIX_PATH" --force

log "Installed pi-vscode successfully! Reload VS Code to start using Pi."
