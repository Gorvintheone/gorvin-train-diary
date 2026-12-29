#!/usr/bin/env bash
# Az edzésnapló telepítése és frissítése egy nginxes szerveren, a többi oldal mellé.
#
#   bash telepites.sh edzes.gorvinws.com            új címre
#   bash telepites.sh gorvinws.com --lecserel       egy meglévő oldal helyére
#   bash telepites.sh gorvinws.com --vissza         a lecserélt oldal visszaállítása
#   bash telepites.sh gorvinws.com --email          a levélküldő (Scaleway) kulcsainak beírása
#
# A többi oldalhoz és a szerver saját Node-jához nem nyúl. Lecserélésnél a régi
# oldal fájljai a helyükön maradnak, az nginx beállításáról mentés készül.
# Újra futtatva a legfrissebb változatra frissít.
set -euo pipefail
# Ha mégis elfogyna a memória, a rendszer ezt állítsa le, ne a futó oldalakat
echo 800 2>/dev/null >/proc/self/oom_score_adj || true

DOMAIN="${1:-}"
MODE="${2:-}"
PORT="${PORT:-3917}"
PACKAGE="https://codeload.github.com/Gorvintheone/gorvin-train-diary/tar.gz/refs/heads/kiadas"
NAME="gorvin-train-diary"
BASE="/opt/$NAME"
DATA="/var/lib/$NAME"
ENV_FILE="/etc/$NAME.env"
UNIT="/etc/systemd/system/$NAME.service"
NGINX_BACKUP="/var/backups/$NAME/nginx"

say() { printf '\n\033[1;35m%s\033[0m\n' "$*"; }
stop() { printf '\n\033[1;31mMegálltam: %s\033[0m\n' "$*" >&2; exit 1; }

restore_nginx() {
  BACKUP_DIR="$NGINX_BACKUP" "$BASE/node/bin/node" "$1/deploy/nginx-csere.js" restore
  nginx -t 2>/dev/null || stop "az nginx nem fogadja el a visszaállított beállítást. A mentés itt van: $NGINX_BACKUP"
  systemctl reload nginx
}
# Igaz, ha a cím https-en tényleg az edzésnaplót adja
serves_app() {
  local _ page title
  title="$(grep -o '<title>.*</title>' "$BASE/app/dist/index.html" || true)"
  [[ -n "$title" ]] || return 1
  for _ in $(seq 10); do
    page="$(curl -fsSk --noproxy '*' -m 5 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/" 2>/dev/null || true)"
    if [[ "$page" == *"$title"* ]]; then return 0; fi
    sleep 1
  done
  return 1
}

# ---------- 1. Ellenőrzés, még semmit sem változtat ----------
say "1/6 Ellenőrzöm a szervert"
[[ "$DOMAIN" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || stop "add meg a címet, például: bash telepites.sh edzes.gorvinws.com"
[[ $EUID -eq 0 ]] || stop "root felhasználóként kell futtatni."
[[ "$MODE" =~ ^(|--lecserel|--vissza|--email)$ ]] || stop "ismeretlen kapcsoló: $MODE"
for tool in curl tar gzip systemctl nginx; do
  command -v "$tool" >/dev/null || stop "hiányzik ez a program: $tool"
done
systemctl is-active --quiet nginx || stop "az nginx nem fut ezen a szerveren."
nginx -t 2>/dev/null || stop "az nginx jelenlegi beállítása már most hibás (nginx -t), azt kell előbb rendbe tenni."

if [[ "$MODE" == --vissza ]]; then
  [[ -x "$BASE/node/bin/node" ]] || stop "az app nincs telepítve."
  restore_nginx "$BASE/app"
  say "Visszaállt a régi oldal: https://$DOMAIN"
  echo "Az edzésnapló adatai megmaradtak."
  exit 0
fi

if [[ "$MODE" == --email ]]; then
  [[ -e "$UNIT" && -e "$BASE/app/server/mail-proba.js" ]] || stop "előbb frissítsd az appot: bash telepites.sh $DOMAIN --lecserel"
  say "Levélküldés beállítása"
  read -rp "Scaleway Project ID: " MAIL_PROJECT </dev/tty
  read -rsp "Scaleway Secret Key (nem látszik, ahogy írod): " MAIL_SECRET </dev/tty; echo
  for value in "$MAIL_PROJECT" "$MAIL_SECRET"; do
    [[ "$value" =~ ^[0-9a-fA-F-]{36}$ ]] || stop "ez nem jó, mindkettő 36 karakter, számokból, a-f betűkből és kötőjelekből. Semmi sem változott."
  done
  read -rp "Milyen címre menjen a próbalevél? " MAIL_TO </dev/tty
  # Csak működő kulcs kerül be a beállítások közé
  SCW_PROJECT_ID="$MAIL_PROJECT" SCW_SECRET_KEY="$MAIL_SECRET" "$BASE/node/bin/node" "$BASE/app/server/mail-proba.js" "$MAIL_TO" ||
    stop "a próbalevél nem ment el, ezért semmi sem változott."
  sed -i '/^SCW_/d' "$ENV_FILE"
  printf 'SCW_PROJECT_ID=%s\nSCW_SECRET_KEY=%s\n' "$MAIL_PROJECT" "$MAIL_SECRET" >>"$ENV_FILE"
  systemctl restart "$NAME"
  say "Kész, a próbalevél elment erre a címre: $MAIL_TO"
  exit 0
fi

NGINX_ALL="$(nginx -T 2>/dev/null)"
if grep -qE 'include[[:space:]]+[^;]*sites-enabled/' <<<"$NGINX_ALL"; then
  SITE="/etc/nginx/sites-available/$NAME"; LINK="/etc/nginx/sites-enabled/$NAME"
else
  SITE="/etc/nginx/conf.d/$NAME.conf"; LINK=""
fi
REPLACE=""
if [[ -e "$SITE" ]]; then
  grep -qwF "server_name $DOMAIN;" "$SITE" || stop "az app már egy másik címen fut, lásd: $SITE"
elif sed 's/#.*//' <<<"$NGINX_ALL" | tr '\n' ' ' | grep -oE 'server_name[[:space:]][^;]*' | tr -s '[:space:]' '\n' | grep -xF "$DOMAIN" >/dev/null; then
  if grep -qE "^[[:space:]]*# $NAME\$" <<<"$NGINX_ALL"; then
    REPLACE=done
  elif [[ "$MODE" == --lecserel ]]; then
    REPLACE=yes
  else
    stop "a $DOMAIN címet már használja egy másik oldal. Ha a helyére kerüljön az app: bash telepites.sh $DOMAIN --lecserel"
  fi
fi
if [[ ! -e "$UNIT" ]] && (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
  stop "a $PORT port foglalt. Futtasd így: PORT=3918 bash telepites.sh $DOMAIN"
fi
if [[ -e "$UNIT" ]]; then
  PORT="$(sed -n 's/^PORT=//p' "$ENV_FILE")"
fi
case "$(uname -m)" in
  x86_64) ARCH=x64 ;;
  aarch64) ARCH=arm64 ;;
  *) stop "ismeretlen processzor: $(uname -m)" ;;
esac

MEM_MB="$(awk '/^MemAvailable:/ {print int($2 / 1024)}' /proc/meminfo)"
SWAP_MB="$(awk '/^SwapFree:/ {print int($2 / 1024)}' /proc/meminfo)"
DISK_MB="$(df -Pm /opt | awk 'NR == 2 {print $4}')"
echo "Szabad memória: $MEM_MB MB, swap: $SWAP_MB MB, szabad hely: $DISK_MB MB"
((DISK_MB >= 500)) || stop "kevés a szabad hely, legalább 500 MB kell."
((MEM_MB + SWAP_MB >= 120)) || stop "kevés a szabad memória, legalább 120 MB kell. Küldd el ezt az üzenetet, és megnézzük, mi foglalja."

# ---------- 2. Saját Node, a rendszerétől külön ----------
say "2/6 Node.js, csak ennek az appnak"
mkdir -p "$BASE"
TMP="$(mktemp -d -p "$BASE")"; trap 'rm -rf "$TMP"' EXIT
if [[ ! -x "$BASE/node/bin/node" ]]; then
  DIST="https://nodejs.org/dist/latest-v22.x"
  curl -fsSL "$DIST/SHASUMS256.txt" -o "$TMP/sums"
  FILE="$(awk '{print $2}' "$TMP/sums" | grep -E "^node-v[0-9.]+-linux-$ARCH\.tar\.gz$")"
  curl -fsSL "$DIST/$FILE" -o "$TMP/$FILE"
  (cd "$TMP" && grep " $FILE\$" sums | sha256sum -c - >/dev/null) || stop "a letöltött Node.js sérült."
  # gzip, mert az xz kicsomagolása sok memóriát kér; az npm nem kell. A /tmp helyett
  # az /opt alatt dolgozik, mert a /tmp sok szerveren a memóriában van.
  mkdir "$TMP/node"
  tar -xzf "$TMP/$FILE" -C "$TMP/node" --strip-components=1 "${FILE%.tar.gz}/bin/node" "${FILE%.tar.gz}/LICENSE"
  rm "$TMP/$FILE"
  "$TMP/node/bin/node" -v >/dev/null || stop "a Node.js 22 nem fut ezen a rendszeren, túl régi lehet."
  mv "$TMP/node" "$BASE/node"
fi
"$BASE/node/bin/node" -v

# ---------- 3. A kész csomag letöltése egy új mappába ----------
say "3/6 Az app letöltése"
NEW="$BASE/app-$(date +%Y%m%d-%H%M%S)"
curl -fsSL "$PACKAGE" -o "$TMP/app.tar.gz"
mkdir "$TMP/app"
tar -xzf "$TMP/app.tar.gz" -C "$TMP/app" --strip-components=1 --no-same-owner
[[ -s "$TMP/app/VERSION" && -s "$TMP/app/dist/index.html" ]] || stop "a letöltött csomag hiányos."
echo "Változat: $(cat "$TMP/app/VERSION")"
if [[ "$REPLACE" == yes ]]; then
  "$BASE/node/bin/node" "$TMP/app/deploy/nginx-csere.js" check "$DOMAIN" "$PORT" <<<"$NGINX_ALL" ||
    stop "a mostani $DOMAIN oldalt nem tudom biztonságosan lecserélni. Semmi sem változott, küldd el ezt az üzenetet."
fi
chmod 755 "$TMP/app"
mv "$TMP/app" "$NEW"

# ---------- 4. Beállítások és szolgáltatás ----------
say "4/6 Beállítások"
id "$NAME" >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin "$NAME"
install -d -o "$NAME" -g "$NAME" -m 700 "$DATA"

if [[ ! -e "$ENV_FILE" ]]; then
  read -rp "Főadmin felhasználónév: " ADMIN_USER </dev/tty
  while :; do
    read -rsp "Főadmin jelszó (nem látszik, ahogy írod): " ADMIN_PASS </dev/tty; echo
    read -rsp "Még egyszer: " AGAIN </dev/tty; echo
    if [[ ${#ADMIN_PASS} -lt 8 ]]; then echo "Legalább 8 karakter kell."
    elif [[ "$ADMIN_PASS" != "$AGAIN" ]]; then echo "Nem egyezik, próbáld újra."
    else break; fi
  done
  quote() { local v="${1//\\/\\\\}"; printf '"%s"' "${v//\"/\\\"}"; }
  (umask 077; cat >"$ENV_FILE" <<ENV
NODE_ENV=production
HOST=127.0.0.1
PORT=$PORT
DATABASE_URL=file:$DATA/gorvin.db
ADMIN_USERNAME=$(quote "$ADMIN_USER")
ADMIN_PASSWORD=$(quote "$ADMIN_PASS")
ENV
  )
fi

cat >"$UNIT" <<UNITFILE
[Unit]
Description=Gorvin Train Diary
After=network.target

[Service]
User=$NAME
WorkingDirectory=$BASE/app
EnvironmentFile=$ENV_FILE
ExecStart=$BASE/node/bin/node --max-old-space-size=128 server/index.js
Restart=on-failure
RestartSec=3
# Memóriahiánynál ez álljon le előbb, ne a szerver többi oldala
MemoryMax=220M
OOMScoreAdjust=500
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
UNITFILE

# Naponta mentés; a 30 napnál régebbieket törli, a frissítések előttieket is
cat >"/etc/systemd/system/$NAME-mentes.service" <<UNITFILE
[Unit]
Description=Gorvin Train Diary, napi mentés

[Service]
Type=oneshot
User=$NAME
WorkingDirectory=$BASE/app
Environment=DATABASE_URL=file:$DATA/gorvin.db
ExecStart=$BASE/node/bin/node --max-old-space-size=64 server/backup.js $DATA/mentesek
MemoryMax=120M
OOMScoreAdjust=800
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA
UNITFILE
cat >"/etc/systemd/system/$NAME-mentes.timer" <<UNITFILE
[Unit]
Description=Gorvin Train Diary, napi mentés

[Timer]
OnCalendar=*-*-* 03:20
Persistent=true

[Install]
WantedBy=timers.target
UNITFILE

# ---------- 5. Átállás az új változatra ----------
say "5/6 Indítás"
OLD="$(readlink "$BASE/app" 2>/dev/null || true)"
systemctl daemon-reload
systemctl stop "$NAME" 2>/dev/null || true
if [[ -e "$DATA/gorvin.db" ]]; then
  install -d -m 700 "$DATA/mentesek"
  for file in "$DATA"/gorvin.db*; do cp -p "$file" "$DATA/mentesek/$(date +%Y%m%d-%H%M%S)-${file##*/}"; done
fi
ln -sfn "$NEW" "$BASE/app"
systemctl enable -q "$NAME"
systemctl start "$NAME" || true

UP=""
for _ in $(seq 20); do
  if curl -fsS --noproxy '*' -o /dev/null "http://127.0.0.1:$PORT/" 2>/dev/null; then UP=1; break; fi
  sleep 1
done
if [[ -z "$UP" ]]; then
  if [[ -n "$OLD" ]]; then ln -sfn "$OLD" "$BASE/app"; systemctl restart "$NAME" || true; fi
  stop "az új változat nem indult el${OLD:+, visszatettem az előzőt}. A hiba itt látszik: journalctl -u $NAME -n 30"
fi
# A főadmin már az adatbázisban van, a jelszó ne maradjon fájlban
sed -i '/^ADMIN_PASSWORD=/d' "$ENV_FILE"
# A mentéseket az app felhasználója kezeli, hogy a régieket törölni tudja
install -d -m 700 "$DATA/mentesek"
chown -R "$NAME:$NAME" "$DATA/mentesek"
systemctl enable -q --now "$NAME-mentes.timer"
systemctl start "$NAME-mentes.service" || echo "Figyelem: a napi mentés nem sikerült: journalctl -u $NAME-mentes -n 20"
# Az aktuális és az előző változat marad meg
for dir in "$BASE"/app-*; do
  [[ "$dir" == "$NEW" || "$dir" == "$OLD" ]] || rm -rf -- "$dir"
done

# ---------- 6. nginx és HTTPS ----------
say "6/6 Webcím"
if [[ "$REPLACE" == yes ]]; then
  BACKUP_DIR="$NGINX_BACKUP" "$BASE/node/bin/node" "$BASE/app/deploy/nginx-csere.js" apply "$DOMAIN" "$PORT" <<<"$NGINX_ALL"
  if ! nginx -t 2>"$TMP/nginx.log"; then
    cat "$TMP/nginx.log"
    restore_nginx "$BASE/app"
    stop "az nginx nem fogadta el az új beállítást, ezért visszaállítottam a régi oldalt."
  fi
  systemctl reload nginx
  if ! serves_app; then
    restore_nginx "$BASE/app"
    stop "a $DOMAIN címen nem jelent meg az app, ezért visszaállítottam a régi oldalt."
  fi
  say "Kész: https://$DOMAIN"
  echo "A régi oldal így hozható vissza: bash telepites.sh $DOMAIN --vissza"
  exit 0
fi
if [[ "$REPLACE" == done ]]; then
  serves_app || stop "az app fut, de a $DOMAIN címen nem látszik."
  say "Frissítve: https://$DOMAIN"
  exit 0
fi
if [[ ! -e "$SITE" ]]; then
  V6=""; [[ -e /proc/net/if_inet6 ]] && V6="listen [::]:80;"
  cat >"$SITE" <<NGINX
server {
    listen 80;
    $V6
    server_name $DOMAIN;

    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
NGINX
  [[ -z "$LINK" ]] || ln -s "$SITE" "$LINK"
  if ! nginx -t 2>"$TMP/nginx.log"; then
    rm -f "$SITE" ${LINK:+"$LINK"}
    cat "$TMP/nginx.log"
    stop "az nginx nem fogadta el az új beállítást, ezért visszavontam. A többi oldalad változatlan."
  fi
  systemctl reload nginx
fi

if grep -q 'ssl_certificate' "$SITE"; then
  say "Kész: https://$DOMAIN"
elif ! getent hosts "$DOMAIN" >/dev/null; then
  say "Az app fut, de a $DOMAIN cím még nem mutat erre a szerverre."
  echo "Vedd fel a DNS-ben, várj pár percet, majd futtasd újra ezt a parancsot."
elif ! command -v certbot >/dev/null; then
  say "Az app fut, de a biztonságos kapcsolathoz (HTTPS) hiányzik a certbot."
  echo "HTTPS nélkül a belépés nem működik. Küldd el ezt az üzenetet, és megnézzük, hogyan kap a többi oldalad tanúsítványt."
else
  certbot --nginx -d "$DOMAIN" --redirect || stop "a tanúsítvány nem jött létre. A többi oldalad változatlan, az app fut, de HTTPS nélkül nem lehet belépni."
  say "Kész: https://$DOMAIN"
fi
