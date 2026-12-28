# Gorvin Train Diary

Edzésnapló edzőknek és klienseknek, a termi krétatábla helyett.

- **Főadmin:** edzőket és klienseket hív meg, klienseket sorol edzőkhöz, letilt és visszaenged.
- **Edző:** előre megírja a hét edzéseit, bejelöli, kié melyik, és látja, kinek hogy ment. A Tábla oldal a terem kijelzőjére való.
- **Kliens:** látja a saját edzéseit, és a végén kommentet és pulzust ír hozzá, amit a többi kliens nem lát.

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

## Élesítés

A `render.yaml` a Render ingyenes csomagjához készült. Annak nincs tartós lemeze, ezért az adatbázis egy külön [Turso](https://turso.tech) adatbázisban legyen: ennek a címe a `DATABASE_URL` (`libsql://...`), a kulcsa a `DATABASE_AUTH_TOKEN`. A főadmin adatait és ezeket a Render felületén kell megadni, a kódba ne kerüljenek.

Más szerveren: `npm ci --include=dev && npm run build`, majd `NODE_ENV=production npm start` egy HTTPS-t adó proxy mögött.

## Felépítés

- `server/`: Express API és libSQL (SQLite) adatbázis
- `src/`: React felület
- `gorvin_backend/`: korábbi Elixir kísérlet, az app nem használja
