// Перевірка внутрішніх посилань у зібраному сайті (dist/).
// Використання: node scripts/check-links.mjs [/base/]
// Для кожного href/src/srcset у HTML перевіряє, що відповідний файл існує в dist/ з урахуванням base.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, posix } from 'node:path';

const base = (process.argv[2] || '/').replace(/\/?$/, '/');
const root = 'dist';
const files = [];
const walk = (d) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : files.push(join(d, f))));
walk(root);

const exists = (p) => {
  const f = join(root, p);
  if (existsSync(f) && statSync(f).isFile()) return true;
  return existsSync(join(f, 'index.html'));
};

let checked = 0;
const broken = [];
for (const file of files.filter((f) => f.endsWith('.html'))) {
  const html = readFileSync(file, 'utf8');
  const pageUrl = base + relative(root, file).split('\\').join('/').replace(/index\.html$/, '');
  const urls = [];
  for (const m of html.matchAll(/\s(?:href|src|poster)="([^"]+)"/g)) urls.push(m[1]);
  for (const m of html.matchAll(/\ssrcset="([^"]+)"/g)) m[1].split(',').forEach((s) => urls.push(s.trim().split(/\s+/)[0]));
  for (const raw of urls) {
    if (/^(https?:|mailto:|tel:|data:|#|\$\{)/.test(raw) || raw.includes('${')) continue;
    const u = raw.replace(/&amp;/g, '&');
    const abs = u.startsWith('/') ? u : posix.join(pageUrl.replace(/[^/]*$/, ''), u);
    const path = abs.split(/[?#]/)[0];
    checked++;
    if (!path.startsWith(base)) { broken.push(`${file}: ${raw} (поза base ${base})`); continue; }
    const inDist = path.slice(base.length);
    if (path.startsWith(base + '_image')) continue; // dev-ендпоінт зображень не з'являється у збірці
    if (!exists(inDist)) broken.push(`${file}: ${raw}`);
  }
}
console.log(`base ${base}: перевірено ${checked} посилань, зламаних: ${broken.length}`);
broken.slice(0, 30).forEach((b) => console.log('  ✗ ' + b));
process.exit(broken.length ? 1 : 0);
