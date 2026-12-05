/* Мінімальний доступний комбобокс (ARIA 1.2): текстове поле + випадаючий список підказок.
   Поле лишається звичайним input — можна ввести значення вручну, якщо підказки недоступні. */
import type { Option } from './novaposhta';

interface Config {
  input: HTMLInputElement;
  /** Повертає підказки для поточного тексту; null — список не показувати. */
  load: (query: string, signal: AbortSignal) => Promise<Option[]> | null;
  onSelect?: (o: Option) => void;
  onInput?: () => void;
  emptyText: string;
  minChars?: number;
}

let uid = 0;

export function combobox({ input, load, onSelect, onInput, emptyText, minChars = 0 }: Config) {
  const id = `cb-${++uid}`;
  const list = document.createElement('ul');
  list.id = id;
  list.className = 'cb-list';
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  input.after(list);
  input.parentElement?.classList.add('cb');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', id);
  input.setAttribute('aria-expanded', 'false');
  input.autocomplete = 'off';

  let options: Option[] = [];
  let active = -1;
  let timer = 0;
  let ctrl: AbortController | null = null;

  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  };
  const setActive = (i: number) => {
    active = i;
    list.querySelectorAll('[role="option"]').forEach((el, n) => el.setAttribute('aria-selected', String(n === i)));
    const el = list.children[i] as HTMLElement | undefined;
    if (el?.id) {
      input.setAttribute('aria-activedescendant', el.id);
      el.scrollIntoView({ block: 'nearest' });
    }
  };
  const render = () => {
    list.replaceChildren();
    if (!options.length) {
      const li = document.createElement('li');
      li.className = 'cb-empty';
      li.textContent = emptyText;
      list.append(li);
    }
    options.forEach((o, i) => {
      const li = document.createElement('li');
      li.id = `${id}-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.textContent = o.label;
      if (o.hint) {
        const s = document.createElement('small');
        s.textContent = o.hint;
        li.append(s);
      }
      // mousedown, щоб вибір спрацював раніше за blur поля
      li.addEventListener('mousedown', (e) => {
        e.preventDefault();
        choose(i);
      });
      list.append(li);
    });
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    active = -1;
  };
  const choose = (i: number) => {
    const o = options[i];
    if (!o) return;
    input.value = o.value;
    close();
    onSelect?.(o);
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const refresh = () => {
    window.clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < minChars) return close();
    timer = window.setTimeout(async () => {
      ctrl?.abort();
      ctrl = new AbortController();
      const p = load(q, ctrl.signal);
      if (!p) return close();
      try {
        options = await p;
        if (document.activeElement === input) render();
      } catch (e) {
        if ((e as Error).name !== 'AbortError') close(); // API недоступне — працює як звичайне поле
      }
    }, 250);
  };

  input.addEventListener('input', () => {
    onInput?.();
    refresh();
  });
  input.addEventListener('focus', refresh);
  input.addEventListener('blur', () => window.setTimeout(close, 120));
  input.addEventListener('keydown', (e) => {
    if (list.hidden) {
      if (e.key === 'ArrowDown') refresh();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(Math.min(active + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(Math.max(active - 1, 0));
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      choose(active);
    } else if (e.key === 'Escape') {
      close();
    }
  });

  return { refresh, close };
}
