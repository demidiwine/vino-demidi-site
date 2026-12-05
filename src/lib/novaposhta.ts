/* Підказки міст і відділень Нової пошти для форми кошика.
   Публічні довідники API Нової пошти працюють без ключа й дозволяють запити з браузера.
   Якщо API недоступне, поля лишаються звичайними текстовими — замовлення все одно можна оформити. */

const API = 'https://api.novaposhta.ua/v2.0/json/';

export interface Option {
  label: string;
  hint?: string;
  value: string;
  ref?: string;
}

async function call<T>(calledMethod: string, methodProperties: Record<string, string>, signal?: AbortSignal): Promise<T[]> {
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey: '', modelName: 'AddressGeneral', calledMethod, methodProperties }),
    signal,
  });
  const json = await res.json();
  if (!json?.success) throw new Error((json?.errors || []).join('; ') || 'Nova Poshta API error');
  return json.data as T[];
}

interface Settlement {
  Present: string;
  MainDescription: string;
  SettlementTypeCode: string;
  Area: string;
  Region: string;
  DeliveryCity: string;
  Warehouses: number;
}

/** Населені пункти, куди НП доставляє (з відділеннями). */
export async function searchCities(query: string, signal?: AbortSignal): Promise<Option[]> {
  const data = await call<{ Addresses: Settlement[] }>('searchSettlements', { CityName: query, Limit: '20', Page: '1' }, signal);
  return (data[0]?.Addresses ?? [])
    .filter((a) => a.DeliveryCity && a.Warehouses > 0)
    .slice(0, 10)
    .map((a) => ({
      label: `${a.SettlementTypeCode} ${a.MainDescription}`.trim(),
      // «м. Обухів, Обухівська міськрада, Київська обл.» → підказка: все після назви
      hint: a.Present.split(', ').slice(1).join(', '),
      value: a.Present,
      ref: a.DeliveryCity,
    }));
}

interface Warehouse {
  Description: string;
  Number: string;
}

/** Відділення й поштомати міста; пошук за номером або вулицею. */
export async function searchBranches(cityRef: string, query: string, signal?: AbortSignal): Promise<Option[]> {
  const q = query.trim();
  const props: Record<string, string> = { CityRef: cityRef, Limit: '50', Page: '1' };
  // «12» або «№12» — шукаємо за номером, інакше — за текстом (вулиця, «поштомат»)
  const num = q.replace(/^№\s*/, '').match(/^\d+$/)?.[0];
  if (num) props.WarehouseId = num;
  else if (q) props.FindByString = q;
  const data = await call<Warehouse>('getWarehouses', props, signal);
  return data.map((w) => ({ label: w.Description, value: w.Description }));
}
