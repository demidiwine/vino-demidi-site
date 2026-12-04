/* robots.txt з адресою карти сайту. Для тестових збірок (build:preview) його перезаписує
   scripts/preview-noindex.mjs на повну заборону індексації. */
import type { APIRoute } from 'astro';
import { url } from '../lib/url';

export const GET: APIRoute = ({ site }) =>
  new Response(
    `User-agent: *\nAllow: /\nDisallow: /cart/\n\nSitemap: ${new URL(url('/sitemap.xml'), site).href}\n`,
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
  );
