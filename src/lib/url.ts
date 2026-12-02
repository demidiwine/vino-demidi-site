/* ---------- Внутрішні посилання з урахуванням base ----------
   Сайт може жити в корені домену (demidi.wine) або в підпапці (тимчасово на GitHub Pages:
   <owner>.github.io/<repo>/). Підпапку задає BASE_PATH під час збірки (astro.config.mjs).
   Усі внутрішні посилання, що починаються з «/», проводимо через url(). */

const BASE = (import.meta.env.BASE_URL || '/').replace(/\/+$/, ''); // '' для кореня, '/repo' для підпапки

/** '/wines/' → '/repo/wines/'; зовнішні (https:, mailto:, tel:) і якорі «#…» не змінюються. */
export function url(path: string) {
  if (!path || !path.startsWith('/') || path.startsWith('//')) return path;
  if (BASE && (path === BASE || path.startsWith(`${BASE}/`))) return path; // уже з base
  return `${BASE}${path}`;
}
