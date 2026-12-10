/* Перевірка віку через Дію (сценарій «Валідація віку»).
   Сервер — public/api/diia-callback.php: створює запит у Дії і приймає від неї відповідь «так/ні».
   Персональних даних покупця сайт не отримує. */
import { url } from './url';
import { AGE_CHECK } from './forms';

const ENDPOINT = () => url('/api/diia-callback.php');
const KEY = 'demidi-age-diia';
const TEST_KEY = 'demidi-diia-test';
const DRAFT_KEY = 'demidi-checkout-draft';
const VALID_MS = 24 * 60 * 60 * 1000; // підтвердження діє добу

const ls = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
  del(k: string) {
    try {
      localStorage.removeItem(k);
    } catch {}
  },
};

/** Чи показувати крок перевірки віку. У режимі 'test' — лише після відкриття кошика з ?diiatest */
export function ageCheckEnabled() {
  if (AGE_CHECK === 'on') return true;
  if (AGE_CHECK !== 'test') return false;
  const p = new URLSearchParams(location.search);
  if (p.has('diiatest')) ls.set(TEST_KEY, p.get('diiatest') === '0' ? '' : '1');
  return ls.get(TEST_KEY) === '1';
}

/** requestId підтвердженої перевірки (або null) */
export function verifiedRequest(): string | null {
  try {
    const v = JSON.parse(ls.get(KEY) || 'null');
    if (v && v.ok && Date.now() - v.at < VALID_MS) return v.requestId;
  } catch {}
  return null;
}

export function markVerified(requestId: string) {
  ls.set(KEY, JSON.stringify({ requestId, ok: true, at: Date.now() }));
}

export async function startCheck(): Promise<{ requestId: string; deeplink: string }> {
  const res = await fetch(`${ENDPOINT()}?action=start`, { cache: 'no-store' });
  const json = await res.json().catch(() => null);
  if (!json?.ok || !json.deeplink) throw new Error(json?.error || 'diia start failed');
  return { requestId: json.requestId, deeplink: json.deeplink };
}

export async function checkStatus(requestId: string): Promise<'pending' | 'ok' | 'fail' | 'unknown'> {
  const res = await fetch(`${ENDPOINT()}?action=status&requestId=${encodeURIComponent(requestId)}`, { cache: 'no-store' });
  const json = await res.json().catch(() => null);
  if (!json?.ok) return 'unknown';
  if (json.status === 'done') return json.success ? 'ok' : 'fail';
  return json.status === 'pending' ? 'pending' : 'unknown';
}

/** Чернетка форми — щоб дані не загубилися, поки покупець підтверджує вік у застосунку Дія */
export function saveDraft(form: HTMLFormElement) {
  const fields: Record<string, string> = {};
  form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[name], textarea[name]').forEach((el) => {
    if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')) {
      if (el.checked) fields[el.name] = el.type === 'checkbox' ? 'on' : el.value;
    } else if (el.value) fields[el.name] = el.value;
  });
  ls.set(DRAFT_KEY, JSON.stringify({ at: Date.now(), fields }));
}

export function restoreDraft(form: HTMLFormElement) {
  try {
    const d = JSON.parse(ls.get(DRAFT_KEY) || 'null');
    ls.del(DRAFT_KEY);
    if (!d || Date.now() - d.at > 30 * 60 * 1000) return false;
    if (d.fields.phone) form.dispatchEvent(new CustomEvent('phone:restore', { detail: d.fields.phone }));
    Object.entries(d.fields as Record<string, string>).forEach(([name, value]) => {
      if (name === 'phone') return;
      form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(`[name="${CSS.escape(name)}"]`).forEach((el) => {
        if (el instanceof HTMLInputElement && el.type === 'radio') {
          el.checked = el.value === value;
          if (el.checked) el.dispatchEvent(new Event('change', { bubbles: true })); // оновлює поля доставки
        }
        else if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = true;
        else el.value = value;
      });
    });
    return true;
  } catch {
    return false;
  }
}
