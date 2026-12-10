/* Країни для поля телефону: код, прапорець, кількість цифр національного номера та групи для форматування.
   Україна — за замовчуванням. min/max — без коду країни і без «0» на початку. */
export interface Country {
  iso: string;
  name: string;
  flag: string;
  code: string;
  min: number;
  max: number;
  groups: number[];
}

export const COUNTRIES: Country[] = [
  { iso: 'UA', name: 'Україна', flag: '🇺🇦', code: '380', min: 9, max: 9, groups: [2, 3, 2, 2] },
  { iso: 'PL', name: 'Польща', flag: '🇵🇱', code: '48', min: 9, max: 9, groups: [3, 3, 3] },
  { iso: 'DE', name: 'Німеччина', flag: '🇩🇪', code: '49', min: 10, max: 11, groups: [3, 4, 4] },
  { iso: 'CZ', name: 'Чехія', flag: '🇨🇿', code: '420', min: 9, max: 9, groups: [3, 3, 3] },
  { iso: 'SK', name: 'Словаччина', flag: '🇸🇰', code: '421', min: 9, max: 9, groups: [3, 3, 3] },
  { iso: 'MD', name: 'Молдова', flag: '🇲🇩', code: '373', min: 8, max: 8, groups: [2, 3, 3] },
  { iso: 'RO', name: 'Румунія', flag: '🇷🇴', code: '40', min: 9, max: 9, groups: [3, 3, 3] },
  { iso: 'HU', name: 'Угорщина', flag: '🇭🇺', code: '36', min: 8, max: 9, groups: [2, 3, 4] },
  { iso: 'LT', name: 'Литва', flag: '🇱🇹', code: '370', min: 8, max: 8, groups: [3, 2, 3] },
  { iso: 'LV', name: 'Латвія', flag: '🇱🇻', code: '371', min: 8, max: 8, groups: [2, 3, 3] },
  { iso: 'EE', name: 'Естонія', flag: '🇪🇪', code: '372', min: 7, max: 8, groups: [4, 4] },
  { iso: 'AT', name: 'Австрія', flag: '🇦🇹', code: '43', min: 10, max: 13, groups: [3, 3, 7] },
  { iso: 'IT', name: 'Італія', flag: '🇮🇹', code: '39', min: 9, max: 10, groups: [3, 3, 4] },
  { iso: 'ES', name: 'Іспанія', flag: '🇪🇸', code: '34', min: 9, max: 9, groups: [3, 3, 3] },
  { iso: 'FR', name: 'Франція', flag: '🇫🇷', code: '33', min: 9, max: 9, groups: [1, 2, 2, 2, 2] },
  { iso: 'PT', name: 'Португалія', flag: '🇵🇹', code: '351', min: 9, max: 9, groups: [3, 3, 3] },
  { iso: 'NL', name: 'Нідерланди', flag: '🇳🇱', code: '31', min: 9, max: 9, groups: [1, 4, 4] },
  { iso: 'BE', name: 'Бельгія', flag: '🇧🇪', code: '32', min: 9, max: 9, groups: [3, 2, 2, 2] },
  { iso: 'GB', name: 'Велика Британія', flag: '🇬🇧', code: '44', min: 10, max: 10, groups: [4, 6] },
  { iso: 'IE', name: 'Ірландія', flag: '🇮🇪', code: '353', min: 9, max: 9, groups: [2, 3, 4] },
  { iso: 'SE', name: 'Швеція', flag: '🇸🇪', code: '46', min: 9, max: 9, groups: [2, 3, 2, 2] },
  { iso: 'NO', name: 'Норвегія', flag: '🇳🇴', code: '47', min: 8, max: 8, groups: [3, 2, 3] },
  { iso: 'DK', name: 'Данія', flag: '🇩🇰', code: '45', min: 8, max: 8, groups: [2, 2, 2, 2] },
  { iso: 'FI', name: 'Фінляндія', flag: '🇫🇮', code: '358', min: 9, max: 10, groups: [2, 3, 5] },
  { iso: 'CH', name: 'Швейцарія', flag: '🇨🇭', code: '41', min: 9, max: 9, groups: [2, 3, 2, 2] },
  { iso: 'GE', name: 'Грузія', flag: '🇬🇪', code: '995', min: 9, max: 9, groups: [3, 3, 3] },
  { iso: 'IL', name: 'Ізраїль', flag: '🇮🇱', code: '972', min: 9, max: 9, groups: [2, 3, 4] },
  { iso: 'US', name: 'США', flag: '🇺🇸', code: '1', min: 10, max: 10, groups: [3, 3, 4] },
  { iso: 'CA', name: 'Канада', flag: '🇨🇦', code: '1', min: 10, max: 10, groups: [3, 3, 4] },
];

export const byIso = (iso: string) => COUNTRIES.find((c) => c.iso === iso) ?? COUNTRIES[0];

/** Цифри номера без коду країни: прибираємо зайве, «0» на початку (крім Італії) і обрізаємо до максимуму */
export function nationalDigits(raw: string, c: Country) {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith(c.code) && d.length > c.max) d = d.slice(c.code.length); // вставили повний номер з кодом
  if (c.iso !== 'IT') d = d.replace(/^0+/, '');
  return d.slice(0, c.max);
}

export function formatNational(d: string, c: Country) {
  const out: string[] = [];
  let i = 0;
  for (const g of c.groups) {
    if (i >= d.length) break;
    out.push(d.slice(i, i + g));
    i += g;
  }
  if (i < d.length) out[out.length - 1] += d.slice(i);
  return out.join(' ');
}

export const placeholderFor = (c: Country) => formatNational('5'.repeat(c.max), c).replace(/5/g, '_');
