# Gorvin Train Diary

Edzésnapló edzőknek és klienseknek, a termi krétatábla helyett.

- **Főadmin:** edzőket és klienseket hív meg, klienseket sorol edzőkhöz, letilt és visszaenged.
- **Edző:** előre megírja a hét edzéseit, bejelöli, kié melyik (akár egy egész csoportnak), és látja, kinek hogy ment. Válaszolhat a kommentekre, és egy egész hetet át tud másolni. Az Áttekintőben látja, ki végzett ma, ki maradt ki, és ki fáradt. A Tábla oldal a terem kijelzőjére való.
- **Kliens:** látja a saját edzéseit, és a végén kommentet és pulzust ír hozzá, amit a többi kliens nem lát. Kereshet a teljes naplójában, és követi a csúcsait, a sorozatait és a jelvényeit. Felveheti a versenyeit, az app visszaszámolja a napokat, és a végeredményt az edzőjével együtt kommentelhetik.

Regisztrálni csak meghívóval lehet. Egy meghívó 14 napig él, és egyszer használható.

## Indítás a saját gépen

Node.js 22.9 vagy újabb kell hozzá.

```bash
npm install
cp .env.example .env    # majd írd be a .env fájlba a főadmin nevét és jelszavát
npm run dev
```

Az app a http://localhost:5173 címen nyílik meg. Az adatok a `data/gorvin.db` fájlban vannak, erről érdemes mentést készíteni.

Tesztek: `npm test`

## Élesítés saját szerverre

Nginxes szerverre, a meglévő oldalak mellé, root felhasználóként:

```bash
curl -fsSL https://raw.githubusercontent.com/Gorvintheone/gorvin-train-diary/web-app/deploy/telepites.sh -o telepites.sh
bash telepites.sh gorvinws.com --lecserel   # a mostani oldal helyére
bash telepites.sh gorvinws.com --vissza     # a régi oldal visszaállítása
```

A telepítő saját Node.js-t, szolgáltatást és nginx beállítást hoz létre, a többi oldalhoz nem nyúl. A kész csomagot a `kiadas` ágról tölti le, így kevés memóriával is elfut. Újra futtatva frissít, előtte menti az adatbázist, és ha az új változat nem indul el, visszateszi az előzőt.

Új változat feltétele a saját gépről, commit után: `npm run deploy`. Helyben építi össze az appot, feltölti a `kiadas` ágra, majd elindítja a szerveren a frissítést.

- E-mail: `bash telepites.sh gorvinws.com --email` írja be a Scaleway-kulcsokat, próbalevéllel. Az app csak akkor küld levelet, ha a `server/legal.json` `mail` mezője is `true`, mert a tájékoztató szövege is ettől függ
- Adatok: `/var/lib/gorvin-train-diary` (a `mentesek` mappában a napi és a frissítések előtti mentések, 30 napig)
- Napló: `journalctl -u gorvin-train-diary -n 50`

## Adatvédelem

A `server/legal.json` tartalmazza az üzemeltető adatait és a tájékoztató változatát. Amíg hiányos, a `kiadas.sh` nem tölt fel új csomagot. Ha a tájékoztató vagy a hozzájárulás szövege érdemben változik, írd át a `version` mezőt: ettől mindenkinek újra el kell fogadnia. Kisebb változásnál a korábbi változatot írd be a `stillAccepted` listába: ekkor csak egyszer szól róla az app (a szövege a `src/views/Terms.jsx` végén van).

## Felépítés

- `brand.json`: az app neve, a belépőoldal mottója és a lábléc; innen veszi a böngésző, a telefonos ikon felirata és a logó. Az ikonok a `public/` mappában vannak
- `deploy/`: telepítő a saját szerverhez
- `server/`: Express API és libSQL (SQLite) adatbázis
- `src/`: React felület
- `gorvin_backend/`: korábbi Elixir kísérlet, az app nem használja
