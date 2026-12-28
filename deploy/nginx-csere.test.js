import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rewrite } from './nginx-csere.js';

const certbot = `# portfolio
server {
    server_name gorvinws.com www.gorvinws.com;
    root /var/www/gorvinws; # régi { oldal
    index index.html;
    location / {
        try_files $uri $uri/ /index.html;
    }
    location ~* \\.(js|css)$ { expires 30d; add_header X "a;}b"; }
    listen 443 ssl; # managed by Certbot
    ssl_certificate /etc/letsencrypt/live/gorvinws.com/fullchain.pem; # managed by Certbot
    ssl_certificate_key /etc/letsencrypt/live/gorvinws.com/privkey.pem; # managed by Certbot
}
server {
    if ($host = gorvinws.com) {
        return 301 https://$host$request_uri;
    } # managed by Certbot
    listen 80;
    server_name gorvinws.com www.gorvinws.com;
    return 404; # managed by Certbot
}
`;
const other = `server {
    listen 443 ssl;
    server_name test.gorvinws.com;
    root /var/www/test;
    location / { try_files $uri /index.html; }
    ssl_certificate /x;
}
`;

test('replaces the content and keeps the certificate and other sites', () => {
  const { result, tls } = rewrite(certbot + other, 'gorvinws.com', 3917);
  assert.equal(tls, true);
  assert.ok(result.endsWith(other));
  assert.match(result, /proxy_pass http:\/\/127\.0\.0\.1:3917;/);
  assert.match(result, /letsencrypt\/live\/gorvinws\.com\/fullchain\.pem; # managed by Certbot/);
  assert.equal(result.match(/try_files/g).length, 1);
  assert.ok(!result.includes('expires'));
  assert.ok(result.includes(certbot.slice(certbot.indexOf('    if ($host'))));
});

test('plain http that served the old page now goes to https', () => {
  const { result, tls } = rewrite('server { listen 80; server_name a.hu; root /w; location / { try_files $uri =404; } }', 'a.hu', 1);
  assert.equal(tls, false);
  assert.match(result, /return 301 https/);
  assert.ok(!result.includes('try_files'));
});

test('leaves files without the domain alone', () => assert.equal(rewrite(other, 'gorvinws.com', 1), null));

test('refuses what it cannot replace safely', () => {
  const secure = (inside) => `server { listen 443 ssl; ssl_certificate /x; ${inside} }`;
  assert.throws(() => rewrite(secure('server_name a.hu b.hu;'), 'a.hu', 1), /b\.hu/);
  assert.throws(() => rewrite(secure('server_name a.hu; location /api { proxy_pass http://127.0.0.1:9; }'), 'a.hu', 1), /proxy_pass/);
  assert.throws(() => rewrite(secure('server_name a.hu; return 301 https://b.hu;'), 'a.hu', 1), /átirányít|irányít át/);
  assert.throws(() => rewrite('server { server_name a.hu;', 'a.hu', 1), /lezáratlan/);
});
