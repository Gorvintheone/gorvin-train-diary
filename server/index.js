import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.js';
import { ensureAdmin, openDb } from './db.js';
import legal from './legal.json' with { type: 'json' };
import { createPostman } from './mail.js';
import { createMailer } from './mailer.js';

const root = path.resolve(import.meta.dirname, '..');
const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT ?? 3001);

let url = process.env.DATABASE_URL;
if (!url) {
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  url = `file:${path.join(root, 'data', 'gorvin.db')}`;
}

try {
  const db = await openDb({ url, authToken: process.env.DATABASE_AUTH_TOKEN });
  await ensureAdmin(db, {
    username: process.env.ADMIN_USERNAME,
    password: process.env.ADMIN_PASSWORD,
    name: process.env.ADMIN_NAME || undefined,
  });
  const postman = createPostman(db, legal.mail ? createMailer(process.env) : null);
  let busy = false; // a slow round must not overlap the next one, or a letter could go out twice
  setInterval(async () => {
    if (busy) return;
    busy = true;
    await postman.round().catch((error) => console.error('Az esti levelek köre nem sikerült:', error));
    busy = false;
  }, 60 * 1000);
  createApp(db, { production, distDir: path.join(root, 'dist'), postman }).listen(port, process.env.HOST || undefined, () => {
    console.log(`Gorvin Train Diary: http://localhost:${port}`);
  });
} catch (error) {
  console.error(`Nem indult el a szerver: ${error.message}`);
  process.exit(1);
}
