/* ---------- SEO: розмітка schema.org (JSON-LD) ----------
   Усі дані беруться з файлів контенту (site.json, вина). */
import type { CollectionEntry } from 'astro:content';
import type { Section } from './content';

type Site = Section<'site'>;
const abs = (path: string, base: URL | undefined) => (base ? new URL(path, base).href : path);

/** Виноробня як організація (головна сторінка). */
export function wineryLd(site: Site, home: string, logo: string, image: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Winery',
    name: site.name,
    url: home,
    logo,
    image,
    description: site.description,
    telephone: site.phoneHref.replace(/^tel:/, ''),
    email: site.email,
    address: {
      '@type': 'PostalAddress',
      streetAddress: site.addressParts.street,
      addressLocality: site.addressParts.locality,
      addressRegion: site.addressParts.region,
      postalCode: site.addressParts.postalCode,
      addressCountry: 'UA',
    },
    sameAs: [site.instagram.href],
  };
}

/** Вино як товар з ціною. */
export function productLd(wine: CollectionEntry<'wines'>, site: Site, pageUrl: string, image: string) {
  const w = wine.data;
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: w.fullName,
    description: w.tagline,
    image,
    sku: wine.id,
    url: pageUrl,
    category: 'Вино',
    brand: { '@type': 'Brand', name: site.name },
    ...(w.price > 0 && {
      offers: {
        '@type': 'Offer',
        price: w.price,
        priceCurrency: 'UAH',
        availability: 'https://schema.org/InStock',
        url: pageUrl,
        seller: { '@type': 'Organization', name: site.name },
      },
    }),
  };
}

/** Хлібні крихти: [[назва, абсолютна адреса], …] */
export function breadcrumbsLd(items: [string, string][]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
  };
}

export { abs };
