#!/usr/bin/env bash
# Helyben összeállítja az appot, és frissíti vele a szervert.
#
#   npm run deploy
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

SERVER="${SERVER:-root@gorvinws.com}"
DOMAIN="${DOMAIN:-gorvinws.com}"

bash deploy/kiadas.sh
scp -q deploy/telepites.sh "$SERVER:telepites.sh"
ssh -t "$SERVER" "bash telepites.sh $DOMAIN --lecserel"
