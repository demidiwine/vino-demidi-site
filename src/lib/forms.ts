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
  'https://script.google.com/macros/s/AKfycbystfQDqf6qdmzjz9eu8p-IIj4R080vfJlMZxIGdTCQ45Mz-l0vOPfSNwxoB879xVOPCg/exec';

// Кожну форму можна за потреби направити на окрему адресу; за замовчуванням — спільний обробник.
export const FORM_ENDPOINT = SHEETS_ENDPOINT;
export const SUBSCRIBE_ENDPOINT = SHEETS_ENDPOINT;
export const ORDER_ENDPOINT = SHEETS_ENDPOINT;
export const ORDER_EMAIL = 'vino.demidi@gmail.com';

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
  type: FormType,
  data: Record<string, unknown>,
): Promise<{ ok?: boolean; id?: string | null } | null> {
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
export function showThanks(type: FormType, orderId?: string | null) {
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
