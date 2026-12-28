#!/usr/bin/env bash
# Összeállítja az app kész, linuxos csomagját, és feltölti a `kiadas` ágra.
# A szerver ezt tölti le, így ott nem kell npm és építés, ami kevés memóriával elakadna.
#
#   bash deploy/kiadas.sh
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
[[ -z "$(git status --porcelain)" ]] || { echo "Előbb commitold a módosításaidat."; exit 1; }
# Hiányos adatkezelési tájékoztatóval nem kerülhet ki
node -e 'const l = require("./server/legal.json"); const gaps = ["operator", "email", "hosting"].filter((key) => !l[key]); if (gaps.length) { console.error("Előbb töltsd ki a server/legal.json fájlban: " + gaps.join(", ")); process.exit(1) }'
VERSION="$(git rev-parse --short HEAD)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

git archive HEAD package.json package-lock.json index.html brand.json vite.config.js public src server deploy/nginx-csere.js | tar -x -C "$TMP"
cd "$TMP"
npm ci --include=dev --no-fund --no-audit
npm run build
# A két gyakori szerverprocesszorhoz való adatbázis-modul is bekerül
npm ci --omit=dev --no-fund --no-audit --os=linux --libc=glibc --cpu=x64
cp -R node_modules/@libsql/linux-x64-gnu "$TMP/x64-gnu"
npm ci --omit=dev --no-fund --no-audit --os=linux --libc=glibc --cpu=arm64
mv "$TMP/x64-gnu" node_modules/@libsql/linux-x64-gnu
rm -rf src public index.html brand.json vite.config.js server/*.test.js
echo "$VERSION" >VERSION

git init -q -b kiadas
git add -Af
git -c user.name="$(git -C "$ROOT" log -1 --format=%an)" -c user.email="$(git -C "$ROOT" log -1 --format=%ae)" \
  commit -q -m "Kiadás: $VERSION"
# Csak a legfrissebb csomag marad meg, a forrás előzményei a fejlesztői ágon vannak
git push -q --force "$(git -C "$ROOT" remote get-url origin)" kiadas
echo "Kész, feltöltve: $VERSION"
