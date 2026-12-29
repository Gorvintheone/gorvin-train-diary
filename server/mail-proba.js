// Sends one letter with the given keys, before the installer saves them.
//   SCW_SECRET_KEY=... SCW_PROJECT_ID=... node server/mail-proba.js cim@pelda.hu
import brand from '../brand.json' with { type: 'json' };
import { createMailer, layout } from './mailer.js';

const send = createMailer(process.env);
if (!send || !process.argv[2]) {
  console.error('Használat: SCW_SECRET_KEY=... SCW_PROJECT_ID=... node server/mail-proba.js <cím>');
  process.exit(1);
}
try {
  await send({
    to: process.argv[2],
    subject: `${brand.shortName}: működik a levélküldés`,
    ...layout({ lines: ['Ez egy próbalevél. Ha megjött, az app tud e-mailt küldeni.'], button: { label: 'Az appba', url: brand.url } }),
    // As in the real letters, to see whether it gets through
    headers: { 'List-Unsubscribe': `<${brand.url}/#/fiok>` },
  });
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
