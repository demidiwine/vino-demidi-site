/* Прайс для Google Apps Script: скрипт перераховує суму замовлення за цими цінами,
   щоб суму онлайн-оплати (LiqPay) не можна було підмінити в браузері.
   rroId — ID товару в ПРРО (для фіскального чека LiqPay).
   Джерело — ті самі файли вин у src/content/wines. */
import type { APIRoute } from 'astro';
import { getWines } from '../lib/content';

export const GET: APIRoute = async () => {
  const wines = await getWines();
  const prices = Object.fromEntries(
    wines.filter((w) => w.data.price > 0).map((w) => [w.id, { name: w.data.name, price: w.data.price, rroId: w.data.rroId ?? null }]),
  );
  return new Response(JSON.stringify(prices), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
