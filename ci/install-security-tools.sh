#!/usr/bin/env bash
set -euo pipefail

BIN="${RUNNER_TEMP:-/tmp}/sectools/bin"
mkdir -p "$BIN"

fetch() {
  local name="$1" url="$2" sha="$3" asset="$4" kind="$5" member="${6:-}"
  local tmp; tmp="$(mktemp)"
  if ! curl --fail --silent --show-error --location --retry 3 "$url" --output "$tmp"; then
    local repo="${url#https://github.com/}"
    local rest="https://api.github.com/repos/${repo%%/releases/download/*}/releases/assets/$asset?asset=1"
    echo "기본 다운로드 실패: $name — GitHub REST asset 으로 다시 받는다"
    curl --fail --silent --show-error --location --retry 3 \
      --header 'Accept: application/octet-stream' --header 'X-GitHub-Api-Version: 2022-11-28' \
      "$rest" --output "$tmp" || { rm -f "$tmp"; return 1; }
  fi
  echo "$sha  $tmp" | sha256sum --check --status || { echo "::error::체크섬 불일치: $name ($url)"; exit 1; }
  if [ "$kind" = tar ]; then tar -xzf "$tmp" -C "$BIN" "$member"; else install -m 0755 "$tmp" "$BIN/$name"; fi
  rm -f "$tmp"
  echo "설치: $name (sha256 확인됨)"
}

fetch gitleaks   "https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz" 551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb 378332058 tar gitleaks
fetch osv-scanner "https://github.com/google/osv-scanner/releases/download/v2.6.0/osv-scanner_linux_amd64" ca69b3d3cd08f889a49dc0a383122f71cc528b83803671df5fd874d97485b108 562414718 raw
fetch zizmor     "https://github.com/zizmorcore/zizmor/releases/download/v1.30.1/zizmor-x86_64-unknown-linux-gnu.tar.gz" e65324f4430c2717591937edcec90ccbefaf14c174f8ec9415e03ca875b46e1a 552067642 tar zizmor
fetch actionlint "https://github.com/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz" 8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8 384924896 tar actionlint

if [ -n "${GITHUB_PATH:-}" ]; then echo "$BIN" >> "$GITHUB_PATH"; fi
"$BIN/gitleaks" version
"$BIN/osv-scanner" --version
"$BIN/zizmor" --version
"$BIN/actionlint" -version
