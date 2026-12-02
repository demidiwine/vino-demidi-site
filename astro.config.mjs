// @ts-check
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://demidi.wine',
  output: 'static',
  trailingSlash: 'ignore',
  image: { responsiveStyles: false },
  build: { inlineStylesheets: 'auto' },
});
