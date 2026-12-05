import { getCollection, getEntry, type CollectionEntry } from 'astro:content';
import { url } from './url';

type PageData = CollectionEntry<'pages'>['data'];
export type SectionName = PageData['section'];
export type Section<K extends SectionName> = Extract<PageData, { section: K }>;

/** Тексти секції з src/content/pages/<name>.json, з правильним типом. */
export async function getSection<K extends SectionName>(name: K): Promise<Section<K>> {
  const id = name.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`); // winePage → wine-page.json
  const entry = await getEntry('pages', id);
  if (!entry || entry.data.section !== name) {
    throw new Error(`Content for section "${name}" is missing in src/content/pages/${id}.json`);
  }
  return entry.data as Section<K>;
}

/** Усі видимі вина (без hidden: true), впорядковані за полем order. */
export async function getWines() {
  const wines = await getCollection('wines', (w) => !w.data.hidden);
  return wines.sort((a, b) => a.data.order - b.data.order);
}

export function formatPrice(value: number) {
  return new Intl.NumberFormat('uk-UA').format(value);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Текст із контенту з посиланнями у вигляді [текст](/шлях) → безпечний HTML (решта екранується).
 *  Посилання відкриваються в новій вкладці, щоб не втратити заповнену форму. */
export function inlineLinks(text: string) {
  return esc(text).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) =>
    /^(\/|https?:|mailto:)/.test(href) ? `<a href="${url(href)}" target="_blank" rel="noopener">${label}</a>` : label,
  );
}
