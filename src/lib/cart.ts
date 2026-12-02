/* ---------- Кошик (клієнтський, без бекенду) ----------
   Зберігається в localStorage. Будь-яка зміна шле подію `cart:change` на document,
   тож шапка, шухляда кошика та сторінка /cart/ оновлюються синхронно
   (і між вкладками — через подію storage). */

export interface CartItem {
  slug: string;
  name: string;
  price: number;
  image: string;
  qty: number;
}

const KEY = 'demidi-cart';
export const MAX_QTY = 24;
let memory: CartItem[] = [];

const clamp = (n: number) => Math.max(1, Math.min(MAX_QTY, Math.round(n) || 1));

export function getCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memory = parsed.filter((i) => i && typeof i.slug === 'string' && typeof i.price === 'number' && i.price > 0);
      }
    }
  } catch {}
  return memory.map((i) => ({ ...i }));
}

function save(items: CartItem[]) {
  memory = items;
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {}
  document.dispatchEvent(new CustomEvent('cart:change', { detail: items }));
}

export function addToCart(item: Omit<CartItem, 'qty'>, qty = 1) {
  if (!(item.price > 0)) return;
  const items = getCart();
  const found = items.find((i) => i.slug === item.slug);
  if (found) found.qty = clamp(found.qty + qty);
  else items.push({ ...item, qty: clamp(qty) });
  save(items);
}

export function setQty(slug: string, qty: number) {
  save(getCart().map((i) => (i.slug === slug ? { ...i, qty: clamp(qty) } : i)));
}

export function removeFromCart(slug: string) {
  save(getCart().filter((i) => i.slug !== slug));
}

export function clearCart() {
  save([]);
}

export const cartCount = (items = getCart()) => items.reduce((n, i) => n + i.qty, 0);
export const cartTotal = (items = getCart()) => items.reduce((n, i) => n + i.qty * i.price, 0);

export const formatUAH = (value: number) => `${new Intl.NumberFormat('uk-UA').format(value)} ₴`;

export function onCartChange(cb: (items: CartItem[]) => void) {
  const run = () => cb(getCart());
  document.addEventListener('cart:change', run);
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) run();
  });
  run();
}

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
