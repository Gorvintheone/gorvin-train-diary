// Daily copy of the live database; copies older than the promised 30 days are removed.
//   node server/backup.js <folder>
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';

const KEEP_DAYS = 29; // with a daily run nothing gets older than 30 days
const DAY = 24 * 60 * 60 * 1000;

export async function backup(url, folder, now = new Date()) {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const file = path.join(folder, `${stamp}-gorvin.db`);
  const client = createClient({ url });
  try {
    await client.execute({ sql: 'VACUUM INTO ?', args: [file] });
  } finally {
    client.close();
  }
  fs.chmodSync(file, 0o600);
  for (const name of fs.readdirSync(folder)) {
    const [, year, month, day] = name.match(/^(\d{4})(\d{2})(\d{2})-\d{6}-/) ?? [];
    if (year && now - Date.UTC(year, month - 1, day) > KEEP_DAYS * DAY) fs.rmSync(path.join(folder, name));
  }
  return file;
}

if (process.argv[1] === import.meta.filename) {
  const folder = process.argv[2];
  if (!folder || !process.env.DATABASE_URL) {
    console.error('Használat: DATABASE_URL=file:... node server/backup.js <mappa>');
    process.exit(1);
  }
  console.log(`Mentés kész: ${await backup(process.env.DATABASE_URL, folder)}`);
}
