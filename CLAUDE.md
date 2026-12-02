# Demidi Wine — website

Marketing site for Demidi Wine with product (wine) cards.

## Stack
- **Astro** (static output), **GSAP** for animation (import per component, register plugins once).
- No UI framework unless a component truly needs client-side state.

## Structure
```
public/images/      # all images (uploaded via Pages CMS)
.pages.yml          # Pages CMS admin config
src/
  content/          # ALL texts and images data (Astro content collections)
    wines/          # one file per wine (md/json): name, region, grape, year, price, image, description
    pages/          # copy for each page/section
  content.config.ts # collection schemas (zod) — every field typed
  components/
    sections/       # one component per page section: Hero.astro, Wines.astro, About.astro, Contact.astro…
    ui/             # small reusable pieces: WineCard.astro, Button.astro…
  layouts/
  pages/
  styles/
    tokens.css      # CSS custom properties
    global.css
```

## Rules
1. **Content lives in content files only.** No hardcoded copy, prices or image paths in components — read them via `getCollection` / `getEntry`. Adding a wine = adding one content file.
2. **Design tokens via CSS custom properties** in `src/styles/tokens.css`: colors (`--color-*`), fonts (`--font-*`, `--fs-*`), spacing (`--space-*`), radii, shadows. Components use only `var(--…)`, never raw hex/px values for these.
3. **Mobile-first.** Base styles target small screens; enhance with `min-width` media queries. Prefer fluid `clamp()` for type and spacing. Check 360px, 768px, 1280px+.
4. **One section = one component** in `components/sections/`. Pages only compose sections.
5. **GSAP:** animate in the component's `<script>`, respect `prefers-reduced-motion`, clean up ScrollTriggers; content must be readable without JS.
6. Images live in `public/images/` (the Pages CMS media folder); content files store paths like `/images/wines/kaolin.png`. In components pass them through `img()` from `src/lib/images.ts` into `<Image />` / `getImage()` so they are optimized and base-aware (GitHub Pages subfolder). Always `alt` text from content, lazy-load below the fold.
8. **Pages CMS admin** is configured in `.pages.yml` (Ukrainian labels for the client). When adding/renaming a content field, update `.pages.yml` too. Wines need a `slug` (Latin, = filename = URL).
7. Semantic HTML and accessible contrast; keep styles scoped in components.

## Commands
- `npm run dev` — local dev server
- `npm run build` — production build
- `npm run preview` — preview build
