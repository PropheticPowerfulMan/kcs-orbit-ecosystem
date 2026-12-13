#!/usr/bin/env bash
set -Eeuo pipefail
umask 022
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
RELEASE="${1:-$(git -C "$ROOT" rev-parse HEAD)}"
[[ "$RELEASE" =~ ^[0-9a-f]{40}$ ]] || { echo "A full source commit is required" >&2; exit 1; }
WORK="$(mktemp -d "${TMPDIR:-/tmp}/kcs-asset-release-${RELEASE:0:12}-XXXXXX")"
cleanup() { case "$WORK" in "${TMPDIR:-/tmp}"/kcs-asset-release-*) rm -rf -- "$WORK";; *) exit 1;; esac; }
trap cleanup EXIT
git -C "$ROOT" archive "$RELEASE:KCS Orbit Sentinel" | tar -xf - -C "$WORK"
docker run --rm --network bridge --memory 1500m \
 --tmpfs /tmp:rw,exec,size=256m --tmpfs /app/node_modules:rw,exec,size=512m \
 -e "ASSET_WEB_BASE=${ASSET_WEB_BASE:-/kcs_orbit_sentinel/}" \
 -e "VITE_ASSET_VERSION=$RELEASE" -e VITE_ASSET_ENV=production \
 -e "VITE_NEXUS_PUBLIC_URL=${NEXUS_PUBLIC_URL:-https://kinshasachristianschool.org/}" \
 -v "$WORK/frontend:/app" -w /app node:22-alpine \
 sh -c 'npm ci --ignore-scripts --no-audit --no-fund --cache /tmp/npm && npm run build'
docker build --pull=false --build-arg "SOURCE_REVISION=$RELEASE" \
 -f "$WORK/ops/Dockerfile.production" -t "kcs/asset-sentinel:$RELEASE" "$WORK"
docker image inspect "kcs/asset-sentinel:$RELEASE" --format '{{.Id}}'
