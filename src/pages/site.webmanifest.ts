/* Маніфест для іконки сайту на телефоні («Додати на головний екран»). */
import type { APIRoute } from 'astro';
import { getSection } from '../lib/content';
import { url } from '../lib/url';

export const GET: APIRoute = async () => {
  const site = await getSection('site');
  const manifest = {
    name: site.name,
    short_name: site.name,
    start_url: url('/'),
    display: 'browser',
    background_color: '#ffffff',
    theme_color: '#641c2d',
    icons: [
      { src: url('/icon-192.png'), sizes: '192x192', type: 'image/png' },
      { src: url('/icon-512.png'), sizes: '512x512', type: 'image/png' },
    ],
  };
  return new Response(JSON.stringify(manifest, null, 2), { headers: { 'Content-Type': 'application/manifest+json' } });
};
