/* ---------- Зображення з public/images ----------
   Адмінка (Pages CMS) завантажує картинки в public/images, а у файл контенту пише шлях
   виду «/images/wines/kaolin.png». Тут цей шлях перетворюється на звичайний імпорт Astro,
   тож <Image /> і getImage() стискають картинку в webp потрібних розмірів, а адреса
   автоматично отримує base (працює і на GitHub Pages у підпапці, і на demidi.wine). */

const files = import.meta.glob<{ default: ImageMetadata }>(
  '/public/images/**/*.{jpg,jpeg,png,webp,avif,gif,JPG,JPEG,PNG,WEBP,AVIF,GIF}',
  { eager: true },
);

/** '/images/wines/kaolin.png' → ImageMetadata. Якщо файлу немає — збірка зупиняється з поясненням. */
export function img(path: string): ImageMetadata {
  let clean = path.trim();
  try {
    clean = decodeURI(clean);
  } catch {
    /* шлях без %-кодування */
  }
  clean = clean.replace(/^(\.\.\/)*(public\/)?/, '').replace(/^\/?/, '/');
  const found = files[`/public${clean}`];
  if (!found) {
    throw new Error(`Зображення «${path}» не знайдено в public/images. Перевірте шлях у файлі контенту.`);
  }
  return found.default;
}
