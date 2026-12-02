// Тестова (preview) версія: забороняємо індексацію пошуковиками.
// Запускається після `astro build` командою `npm run build:preview`.
import { writeFileSync } from 'node:fs';

writeFileSync('dist/robots.txt', 'User-agent: *\nDisallow: /\n');
// Netlify / Cloudflare Pages читають _headers і додають заголовок до всіх сторінок
writeFileSync('dist/_headers', '/*\n  X-Robots-Tag: noindex, nofollow\n');
console.log('preview: robots.txt + _headers (noindex) додано в dist/');
