// Egy meglévő nginx oldal tartalmát az edzésnaplóra cseréli, a tanúsítványa megtartásával.
//
//   node nginx-csere.js check   <cím> <port>  < <(nginx -T)   csak megnézi, lehet-e
//   node nginx-csere.js apply   <cím> <port>  < <(nginx -T)   ment és átír
//   node nginx-csere.js restore                              visszaállítja a mentést
//
// Amit nem ért biztosan, ahhoz nem nyúl, hanem hibával megáll.
import fs from 'node:fs';
import path from 'node:path';

const BACKUP = process.env.BACKUP_DIR ?? '/var/backups/gorvin-train-diary/nginx';
const MARK = '# gorvin-train-diary';

class Refusal extends Error {}

/** Splits nginx configuration into nested directives with their source positions. */
export function parse(source) {
  let pos = 0;
  const skip = () => {
    for (;;) {
      while (/\s/.test(source[pos] ?? '')) pos++;
      if (source[pos] !== '#') return;
      while (pos < source.length && source[pos] !== '\n') pos++;
    }
  };
  const word = () => {
    let value = '';
    while (pos < source.length && !/[\s;]/.test(source[pos])) {
      const char = source[pos];
      if ((char === '"' || char === "'") && value === '') {
        pos++;
        while (source[pos] !== char) {
          if (pos >= source.length) throw new Refusal('lezáratlan idézőjel az nginx beállításban.');
          if (source[pos] === '\\') value += source[pos++];
          value += source[pos++];
        }
        pos++;
        return value;
      }
      if (char === '{' && !value.endsWith('$')) break;
      if (char === '$' && source[pos + 1] === '{') {
        const end = source.indexOf('}', pos);
        value += source.slice(pos, end + 1);
        pos = end + 1;
        continue;
      }
      value += char === '\\' ? char + source[++pos] : char;
      pos++;
    }
    return value;
  };
  const list = (nested) => {
    const items = [];
    for (;;) {
      skip();
      if (pos >= source.length) {
        if (nested) throw new Refusal('lezáratlan blokk az nginx beállításban.');
        return items;
      }
      if (source[pos] === '}') {
        if (!nested) throw new Refusal('fölösleges } az nginx beállításban.');
        return items;
      }
      const item = { start: pos, words: [] };
      for (;;) {
        skip();
        if (source[pos] === ';') { pos++; break; }
        if (source[pos] === '{') {
          pos++;
          item.children = list(true);
          item.close = pos++;
          break;
        }
        if (pos >= source.length || source[pos] === '}') throw new Refusal('hiányzó pontosvessző az nginx beállításban.');
        item.words.push(word());
      }
      item.end = pos;
      items.push(item);
    }
  };
  return list(false);
}

const named = (block, name) => block.children.filter((child) => child.words[0] === name);
const servers = (items) =>
  items.flatMap((item) => (item.words[0] === 'server' && item.children ? [item] : item.children ? servers(item.children) : []));
const contains = (items, name) =>
  items.some((item) => item.words[0] === name || (item.children && contains(item.children, name)));

/** Removes a directive together with its line, when nothing else stands on it. */
function cutRange(source, { start, end }) {
  const lineStart = source.lastIndexOf('\n', start - 1) + 1;
  const lineEnd = source.indexOf('\n', end) === -1 ? source.length : source.indexOf('\n', end) + 1;
  const alone = !source.slice(lineStart, start).trim() && /^\s*(#.*)?\s*$/.test(source.slice(end, lineEnd));
  return alone ? [lineStart, lineEnd] : [start, end];
}

/** Returns the rewritten file, or null when the file doesn't serve the domain. */
export function rewrite(source, domain, port) {
  const edits = [];
  let tls = false;
  const roots = [];
  for (const block of servers(parse(source))) {
    const names = named(block, 'server_name').flatMap((item) => item.words.slice(1));
    if (!names.includes(domain)) continue;
    const strangers = names.filter((name) => name !== domain && name !== `www.${domain}`);
    if (strangers.length) throw new Refusal(`a ${domain} közös beállításban van ezzel: ${strangers.join(', ')}.`);

    const secure = named(block, 'ssl_certificate').length > 0;
    const redirects = named(block, 'return').length > 0 || named(block, 'if').some((item) => contains(item.children, 'return'));
    if (!secure && redirects) continue; // sima http, ami már a https-re küld
    if (secure && named(block, 'return').length) throw new Refusal(`a ${domain} most egy másik címre irányít át.`);
    for (const backend of ['proxy_pass', 'fastcgi_pass', 'uwsgi_pass', 'alias']) {
      if (contains(block.children, backend)) throw new Refusal(`a mostani oldal mögött más program vagy mappa is van (${backend}).`);
    }

    const isChallenge = (item) => item.words[0] === 'location' && item.words.some((word) => word.includes('.well-known'));
    const root = named(block, 'root')[0]?.words[1];
    if (root) roots.push(root);
    const dropped = block.children.filter(
      (item) => ['index', 'try_files', 'error_page', 'location'].includes(item.words[0]) && !isChallenge(item),
    );
    const lines = [MARK];
    if (root && !block.children.some(isChallenge)) {
      lines.push(`location ^~ /.well-known/acme-challenge/ { root "${root}"; }`);
    }
    if (secure) {
      tls = true;
      lines.push(
        'location / {',
        `    proxy_pass http://127.0.0.1:${port};`,
        '    proxy_set_header Host $host;',
        '    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;',
        '    proxy_set_header X-Forwarded-Proto $scheme;',
        '}',
      );
    } else {
      lines.push('location / { return 301 https://$host$request_uri; }');
    }
    for (const item of dropped) edits.push([...cutRange(source, item), '']);
    edits.push([block.close, block.close, `\n${lines.map((line) => `    ${line}`).join('\n')}\n`]);
  }
  if (!edits.length) return null;
  let result = source;
  for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0])) result = result.slice(0, start) + text + result.slice(end);
  return { result, tls, roots };
}

function plan(domain, port) {
  const files = [...fs.readFileSync(0, 'utf8').matchAll(/^# configuration file (.+):$/gm)].map((match) => fs.realpathSync(match[1]));
  const changes = [];
  for (const file of new Set(files)) {
    const changed = rewrite(fs.readFileSync(file, 'utf8'), domain, port);
    if (changed) changes.push({ file, ...changed });
  }
  if (!changes.some((change) => change.tls)) throw new Refusal(`nem találom a ${domain} https beállítását.`);
  return changes;
}

function restore() {
  const manifest = path.join(BACKUP, 'lista.json');
  if (!fs.existsSync(manifest)) throw new Refusal('nincs mentés, amit vissza lehetne állítani.');
  for (const { file, copy } of JSON.parse(fs.readFileSync(manifest, 'utf8'))) {
    fs.copyFileSync(path.join(BACKUP, copy), file);
    console.log(`Visszaállítva: ${file}`);
  }
}

function apply(changes) {
  fs.mkdirSync(BACKUP, { recursive: true, mode: 0o700 });
  const manifest = changes.map(({ file }, index) => ({ file, copy: `${index}-${path.basename(file)}` }));
  for (const { file, copy } of manifest) fs.copyFileSync(file, path.join(BACKUP, copy));
  fs.writeFileSync(path.join(BACKUP, 'lista.json'), JSON.stringify(manifest, null, 2));
  // A régi oldal fájljai a helyükön maradnak, de másolat is készül róluk
  const [root] = changes.flatMap((change) => change.roots);
  const copyOfSite = path.join(BACKUP, '..', 'regi-oldal');
  if (root && fs.existsSync(root) && !fs.existsSync(copyOfSite)) {
    fs.cpSync(root, copyOfSite, { recursive: true, filter: (source) => !source.endsWith('/node_modules') });
    console.log(`Másolat a régi oldalról: ${path.resolve(copyOfSite)}`);
  }
  for (const { file, result } of changes) {
    fs.writeFileSync(file, result);
    console.log(`Átírva: ${file}`);
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === import.meta.filename) {
  const [mode, domain, port] = process.argv.slice(2);
  try {
    if (mode === 'restore') restore();
    else {
      const changes = plan(domain, port);
      if (mode === 'apply') apply(changes);
    }
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}
