/* Карта сайту для Google: головна, каталог, сторінки вин і документи.
   Кошик і 404 не включаємо (вони закриті від індексації). */
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { getWines } from '../lib/content';
import { url } from '../lib/url';

export const GET: APIRoute = async ({ site }) => {
  const wines = await getWines();
  const legal = await getCollection('legal');
  const paths: [string, string][] = [
    ['/', '1.0'],
    ['/wines/', '0.9'],
    ...wines.map((w): [string, string] => [`/wines/${w.id}/`, '0.8']),
    ...legal.map((l): [string, string] => [`/${l.id}/`, '0.3']),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map(([p, pr]) => `  <url><loc>${new URL(url(p), site).href}</loc><priority>${pr}</priority></url>`).join('\n')}
</urlset>
`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
