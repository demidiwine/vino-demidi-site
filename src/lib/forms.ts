/* ---------- Куди надсилаються форми сайту ----------
   Сайт статичний (без власного сервера). Заявки приймає Google Apps Script,
   який записує їх у Google Таблицю і надсилає повідомлення в Telegram-групу.
   Код скрипта та покрокова інструкція: integrations/google-apps-script/.

   Після публікації скрипта (Deploy → Web app) вставте його адресу в SHEETS_ENDPOINT:
     export const SHEETS_ENDPOINT = 'https://script.google.com/macros/s/…/exec';

   Поки адреса порожня:
   • форма запитання та замовлення відкривають поштовий клієнт (mailto:) з готовим листом;
   • форма підписки показує повідомлення про успіх і пише примітку в консоль.

   ВАЖЛИВО: токен Telegram-бота НЕ вписується сюди — він зберігається тільки в налаштуваннях скрипта. */
export const SHEETS_ENDPOINT =
  'https://script.google.com/macros/s/AKfycbxqpEZ5VMkRlHnZyb0F-9Nmc77H70DhwJP5DzH_m40gBcNedmEyATZ59ozLHHltPWbaRQ/exec';

// Кожну форму можна за потреби направити на окрему адресу; за замовчуванням — спільний обробник.
export const FORM_ENDPOINT = SHEETS_ENDPOINT;
export const SUBSCRIBE_ENDPOINT = SHEETS_ENDPOINT;
export const ORDER_ENDPOINT = SHEETS_ENDPOINT;

export type FormType = 'order' | 'question' | 'subscribe';

/** Назва прихованого поля-пастки для ботів (людина його не бачить і не заповнює). */
export const HONEYPOT = 'website';

/** true, якщо приховане поле-пастку заповнено — це бот, заявку не надсилаємо. */
export function isBot(form: HTMLFormElement) {
  const trap = form.querySelector<HTMLInputElement>(`input[name="${HONEYPOT}"]`);
  return Boolean(trap && trap.value.trim());
}

/** Надсилає заявку. Тип text/plain — щоб Google Apps Script приймав запит без CORS-перевірки (preflight).
 *  Повертає відповідь скрипта ({ ok, id }) — id використовується як номер замовлення. */
export async function postForm(
  endpoint: string,
  type: FormType | 'pay' | 'manager',
  data: Record<string, unknown>,
): Promise<{ ok?: boolean; id?: string | null; liqpay?: LiqpayForm | null } | null> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ type, page: location.pathname, ...data }),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`Form endpoint responded ${res.status}`);
  const json = await res.json().catch(() => null);
  if (json && json.ok === false) throw new Error(json.error || 'Form endpoint error');
  return json;
}

/** Відкриває вікно подяки з конфеті (компонент ThankYouModal у Base.astro). */
export function showThanks(type: FormType | 'paid', orderId?: string | null) {
  window.dispatchEvent(new CustomEvent('vd:thanks', { detail: { type, orderId } }));
}

/** Відкриває поштовий клієнт із готовим листом (через тимчасове посилання mailto:). */
export function openMailto(to: string, subject: string, body: string) {
  const a = document.createElement('a');
  a.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/* ---------- Онлайн-оплата LiqPay ----------
   Ключі LiqPay зберігаються ТІЛЬКИ в налаштуваннях Google Apps Script (Script properties).
   Сайт лише просить у скрипта підписаний платіж і переводить покупця на сторінку LiqPay.
   Якщо скрипт ще не має ключів, він повертає liqpay: null — тоді замовлення оформлюється
   як «оплата після дзвінка менеджера». Щоб сховати вибір онлайн-оплати, поставте false. */
export const ONLINE_PAYMENT = true; // увімкнено для всіх товарів 05.12.2026

/* Поки ONLINE_PAYMENT = false, онлайн-оплату можна дозволити лише для окремих товарів (slug).
   Вибір оплати карткою з'являється, тільки коли в кошику є ЛИШЕ ці товари.
   05.12.2026: тестова «Екскурсія» — для перевірки оплати й фіскального чека. */
export const ONLINE_PAYMENT_ONLY: string[] = [];

export const LIQPAY_CHECKOUT = 'https://www.liqpay.ua/api/3/checkout';

export interface LiqpayForm {
  data: string;
  signature: string;
}

/** Переводить покупця на сторінку оплати LiqPay (POST-форма, як вимагає LiqPay). */
export function goToLiqpay(p: LiqpayForm) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = LIQPAY_CHECKOUT;
  form.acceptCharset = 'utf-8';
  form.hidden = true;
  for (const [name, value] of Object.entries({ data: p.data, signature: p.signature })) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

export type PayStatus = 'paid' | 'pending' | 'failed' | 'unknown';

/** Статус оплати замовлення (скрипт оновлює його, коли LiqPay повідомляє про платіж). */
export async function getPayStatus(orderId: string): Promise<PayStatus> {
  const res = await fetch(`${SHEETS_ENDPOINT}?action=status&order=${encodeURIComponent(orderId)}`, { redirect: 'follow' });
  const json = await res.json().catch(() => null);
  return (json?.status as PayStatus) || 'unknown';
}

/** Запит до скрипта: повторна спроба оплати або перехід на «оплату після дзвінка». */
export async function postOrderAction(type: 'pay' | 'manager', orderId: string, extra: Record<string, unknown> = {}) {
  return postForm(SHEETS_ENDPOINT, type, { id: orderId, ...extra });
}

/** Адреси для LiqPay: куди повернути покупця і звідки скрипт бере прайс. */
export function payUrls(base: string) {
  const root = `${location.origin}${base.replace(/\/?$/, '/')}`;
  return { returnUrl: `${root}cart/`, pricesUrl: `${root}prices.json` };
}

/** Шаблон телефону для атрибута pattern (браузери перевіряють його з прапором v,
 *  тому спецсимволи всередині [...] екрановані). */
export const PHONE_PATTERN = String.raw`[\+0-9\(\)\s\-]{7,20}`;

/* ---------- Перевірка віку через Дію ----------
   'off'  — вимкнено;
   'test' — крок видно лише тестувальникам: відкрийте https://demidi.wine/cart/?diiatest=1
            (вимкнути на своєму пристрої: ?diiatest=0). Працює з тестовим застосунком Дія;
   'on'   — обовʼязково для всіх покупців перед оплатою (лише з робочим токеном Дії). */
export const AGE_CHECK: 'off' | 'test' | 'on' = 'on'; // увімкнено для всіх 10.12.2026
