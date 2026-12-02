// @ts-check
import { defineConfig } from 'astro/config';

// Адреса й підпапка сайту задаються під час збірки (за замовчуванням — корінь demidi.wine).
// Тимчасово на GitHub Pages: SITE_URL=https://<owner>.github.io BASE_PATH=/<repo>/
const SITE_URL = process.env.SITE_URL || 'https://demidi.wine';
const BASE_PATH = process.env.BASE_PATH || '/';

export default defineConfig({
  site: SITE_URL,
  base: BASE_PATH,
  output: 'static',
  trailingSlash: 'ignore',
  image: { responsiveStyles: false },
  build: { inlineStylesheets: 'auto' },
});
