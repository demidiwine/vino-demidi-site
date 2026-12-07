/**
 * Vino Demidi — приймання заявок із сайту.
 * Записує замовлення, запитання та підписки в цю Google Таблицю
 * і надсилає сповіщення в Telegram-групу.
 *
 * Налаштування (один раз): Project Settings (⚙️) → Script properties → додати:
 *   TELEGRAM_TOKEN   — токен бота від @BotFather
 *   TELEGRAM_CHAT_ID — id групи (число з мінусом, напр. -1001234567890)
 * Для онлайн-оплати LiqPay (необовʼязково):
 *   LIQPAY_PUBLIC_KEY  — public_key з кабінету LiqPay
 *   LIQPAY_PRIVATE_KEY — private_key з кабінету LiqPay (нікому не показуйте!)
 *   LIQPAY_SANDBOX     — 1, щоб перевірити оплату без списання грошей (потім видаліть)
 *   ALLOWED_SITES      — (необовʼязково) адреси сайту через кому, напр. https://demidi.wine/
 *   LIQPAY_RRO         — 1, щоб LiqPay автоматично створював фіскальний чек у ПРРО «Каса» Приватбанку
 *                        (з ID товарів із сайту; ПРРО має бути підключене в кабінеті LiqPay)
 *   DIIA_REQUIRED      — 1, щоб не приймати замовлення без підтвердження віку через Дію
 *                        (вмикати лише після запуску перевірки віку для всіх покупців на сайті)
 * Без ключів LiqPay сайт оформлює замовлення як «оплата після дзвінка менеджера».
 * Детально — у файлі ІНСТРУКЦІЯ.md.
 */

const TIMEZONE = 'Europe/Kiev';
const MAX_LEN = 2000; // максимальна довжина одного текстового поля

/** Аркуші таблиці та їхні колонки */
const SHEETS = {
  order: {
    name: 'Замовлення',
    header: ['Дата', 'Номер замовлення', 'Імʼя', 'Прізвище', 'Телефон', 'Email', 'Доставка', 'Місто',
      'Відділення/адреса', 'Товари', 'Сума ₴', 'Коментар', 'Статус', 'Оплата', 'Статус оплати', 'Чек ПРРО (службове)'],
  },
  question: {
    name: 'Запитання',
    header: ['Дата', 'Імʼя', 'Телефон', 'Email', 'Повідомлення', 'Сторінка'],
  },
  subscribe: {
    name: 'Підписки',
    header: ['Дата', 'Email'],
  },
};

/** Колонки аркуша «Замовлення» (номери з 1) */
const COL = { id: 2, email: 6, total: 11, status: 13, payment: 14, payStatus: 15, rro: 16 };

/** Адреси сайту, з яких приймаємо прайс і куди LiqPay повертає покупця */
const DEFAULT_SITES = ['https://demidiwine.github.io/vino-demidi-site/', 'https://demidi.wine/', 'https://www.demidi.wine/'];

const PAY_LABEL = { card: 'Онлайн (LiqPay)', manager: 'Після дзвінка менеджера' };

/* =========================================================
   Точки входу веб-застосунку
   ========================================================= */

/** Перевірка, що скрипт опубліковано: відкрийте адресу /exec у браузері — має бути «OK». */
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action === 'status') return json_({ ok: true, status: payStatusOf_(str_(p.order)) });
  return ContentService.createTextOutput('OK');
}

/** Приймає заявку з сайту (JSON у тілі запиту або звичайні поля форми). */
function doPost(e) {
  try {
    const data = parseBody_(e);

    // Пастка для ботів: приховане поле «website» людина не заповнює
    if (str_(data.website)) return json_({ ok: true, id: null });

    // Повідомлення від LiqPay про результат оплати (поля data + signature)
    if (!data.type && data.data && data.signature) return handleLiqpay_(String(data.data), String(data.signature));

    const type = str_(data.type);
    if (!SHEETS[type] && type !== 'pay' && type !== 'manager') return json_({ ok: false, error: 'unknown type' });

    // Прайс із сайту завантажуємо до блокування (мережевий запит)
    if (type === 'order') {
      data._prices = loadPrices_(str_(data.pricesUrl));
      data._ageOk = diiaVerified_(str_(data.diiaRequestId), str_(data.pricesUrl));
      if (!data._ageOk && PropertiesService.getScriptProperties().getProperty('DIIA_REQUIRED') === '1') {
        return json_({ ok: false, error: 'age not verified' });
      }
    }

    let result;
    const lock = LockService.getScriptLock();
    lock.waitLock(20000); // щоб одночасні заявки не перезаписали одна одну
    try {
      if (type === 'order') result = saveOrder_(data);
      else if (type === 'pay') result = repeatPayment_(data);
      else if (type === 'manager') result = switchToManager_(data);
      else if (type === 'question') result = saveQuestion_(data);
      else result = saveSubscribe_(data);
    } finally {
      lock.releaseLock();
    }

    // Сповіщення в Telegram надсилаємо поза блокуванням; помилка Telegram не скасовує запис у таблицю
    if (result.message) {
      try {
        sendTelegram_(result.message);
      } catch (err) {
        console.error('Telegram error: ' + err);
      }
    }
    return json_({ ok: true, id: result.id || null, liqpay: result.liqpay || null });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/* =========================================================
   Обробка кожного типу заявки
   ========================================================= */

function saveOrder_(data) {
  const c = data.customer || {};
  const items = Array.isArray(data.items) ? data.items : [];
  const phone = str_(c.phone);
  if (!phone && !str_(c.email)) throw new Error('phone or email required');
  if (!items.length || items.length > 50) throw new Error('empty order');

  const id = 'VD-' + Utilities.formatDate(new Date(), TIMEZONE, 'yyMMdd') + '-' +
    Math.floor(1000 + Math.random() * 9000);

  // Ціни й назви беремо з прайсу сайту (prices.json), а не з браузера — суму не можна підмінити
  const prices = data._prices;
  const lines = items.map(function (i) {
    const qty = Math.max(1, Math.min(24, Math.round(num_(i.qty)) || 1));
    if (prices) {
      const p = prices[str_(i.slug)];
      if (!p) throw new Error('unknown item: ' + str_(i.slug));
      return { name: str_(p.name), qty: qty, price: num_(p.price), sum: num_(p.price) * qty, rroId: num_(p.rroId) || null };
    }
    const price = num_(i.price);
    return { name: str_(i.name), qty: qty, sum: num_(i.sum) || qty * price };
  });
  const total = prices
    ? lines.reduce(function (s, l) { return s + l.sum; }, 0)
    : num_(data.total) || lines.reduce(function (s, l) { return s + l.sum; }, 0);
  const delivery = str_(c.deliveryLabel) || str_(c.delivery);
  const place = str_(c.branch) || str_(c.address);

  // Онлайн-оплата лише якщо є ключі LiqPay і сума перевірена за прайсом
  const wantsCard = str_(data.payment) === 'card';
  const card = wantsCard && Boolean(prices) && liqpayReady_();
  const payment = card ? 'card' : 'manager';

  // Товари для фіскального чека (ПРРО): лише якщо в кожного вина є ID товару
  const rro = rroItems_(lines);
  const rroMissing = card && rroEnabled_() && !rro
    ? lines.filter(function (l) { return !l.rroId; }).map(function (l) { return l.name; })
    : [];

  appendRow_('order', [
    now_(), id, str_(c.firstName), str_(c.lastName), phone, str_(c.email), delivery, str_(c.city), place,
    lines.map(function (l) { return l.name + ' × ' + l.qty + ' (' + money_(l.sum) + ' ₴)'; }).join('; '),
    total, str_(c.comment), 'Нове', PAY_LABEL[payment], card ? 'Очікує оплати' : '—',
    rro ? JSON.stringify(rro) : '',
  ]);

  const msg = [
    '🍷 <b>Нове замовлення № ' + esc_(id) + '</b>',
    '',
    lines.map(function (l) { return '• ' + esc_(l.name) + ' × ' + l.qty + ' — ' + money_(l.sum) + ' ₴'; }).join('\n'),
    '',
    '💰 <b>Сума: ' + money_(total) + ' ₴</b>',
    card ? '💳 Оплата онлайн (LiqPay) — очікує оплати' : '📞 Оплата після дзвінка менеджера',
    data._ageOk ? '🪪 Вік підтверджено через Дію' : null,
    rroMissing.length ? '⚠️ Чек ПРРО не буде створено автоматично: немає ID товару для ' + esc_(rroMissing.join(', ')) : null,
    '',
    '👤 ' + esc_((str_(c.firstName) + ' ' + str_(c.lastName)).trim()),
    phone ? '📞 ' + esc_(phone) : null,
    str_(c.email) ? '✉️ ' + esc_(str_(c.email)) : null,
    delivery ? '🚚 ' + esc_(delivery) + (str_(c.city) ? ', ' + esc_(str_(c.city)) : '') + (place ? ', ' + esc_(place) : '') : null,
    str_(c.comment) ? '💬 ' + esc_(str_(c.comment)) : null,
    sheetLink_(),
  ];
  return { id: id, message: compact_(msg), liqpay: card ? liqpayForm_(id, total, str_(data.returnUrl), rro, str_(c.email)) : null };
}

/** Повторна спроба оплати вже створеного замовлення (сума — з таблиці). */
function repeatPayment_(data) {
  const id = str_(data.id);
  const row = findOrderRow_(id);
  if (!row) throw new Error('order not found');
  const sheet = getSheet_('order');
  const payStatus = String(sheet.getRange(row, COL.payStatus).getValue());
  if (/^Оплачено/.test(payStatus) || !liqpayReady_()) return { id: id, message: null, liqpay: null };
  const total = num_(sheet.getRange(row, COL.total).getValue());
  let rro = null;
  try {
    rro = JSON.parse(String(sheet.getRange(row, COL.rro).getValue()) || 'null');
  } catch (err) {
    rro = null;
  }
  const email = String(sheet.getRange(row, COL.email).getValue());
  sheet.getRange(row, COL.payment, 1, 2).setValues([[PAY_LABEL.card, 'Очікує оплати']]);
  return { id: id, message: null, liqpay: liqpayForm_(id, total, str_(data.returnUrl), rro, email) };
}

/** Покупець передумав платити онлайн — менеджер узгодить оплату телефоном. */
function switchToManager_(data) {
  const id = str_(data.id);
  const row = findOrderRow_(id);
  if (!row) throw new Error('order not found');
  const sheet = getSheet_('order');
  if (/^Оплачено/.test(String(sheet.getRange(row, COL.payStatus).getValue()))) return { id: id, message: null };
  sheet.getRange(row, COL.payment, 1, 2).setValues([[PAY_LABEL.manager, 'Не оплачено']]);
  return { id: id, message: '📞 Замовлення № ' + esc_(id) + ': клієнт обрав <b>оплату після дзвінка менеджера</b>.' + sheetLink_() };
}

function saveQuestion_(data) {
  const phone = str_(data.phone);
  const email = str_(data.email);
  if (!phone && !email) throw new Error('phone or email required');

  appendRow_('question', [now_(), str_(data.name), phone, email, str_(data.message), str_(data.page)]);

  const msg = [
    '❓ <b>Нове запитання з сайту</b>',
    '',
    '👤 ' + esc_(str_(data.name)),
    phone ? '📞 ' + esc_(phone) : null,
    email ? '✉️ ' + esc_(email) : null,
    '',
    '💬 ' + esc_(str_(data.message)),
    sheetLink_(),
  ];
  return { message: compact_(msg) };
}

function saveSubscribe_(data) {
  const email = str_(data.email).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('invalid email');

  // Повторну підписку не дублюємо
  const sheet = getSheet_('subscribe');
  const last = sheet.getLastRow();
  if (last > 1) {
    const existing = sheet.getRange(2, 2, last - 1, 1).getValues().map(function (r) { return String(r[0]).toLowerCase(); });
    if (existing.indexOf(email) !== -1) return { message: null };
  }
  appendRow_('subscribe', [now_(), email]);
  return { message: compact_(['✉️ <b>Нова підписка на розсилку</b>', esc_(email), sheetLink_()]) };
}

/* =========================================================
   Таблиця
   ========================================================= */

function getSheet_(type) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const conf = SHEETS[type];
  let sheet = ss.getSheetByName(conf.name);
  if (!sheet) {
    sheet = ss.insertSheet(conf.name);
    sheet.appendRow(conf.header);
    sheet.getRange(1, 1, 1, conf.header.length).setFontWeight('bold').setBackground('#f5f0e6');
    sheet.setFrozenRows(1);
  } else if (sheet.getLastColumn() < conf.header.length) {
    // Аркуш створено старою версією скрипта — дописуємо нові колонки в шапку
    sheet.getRange(1, 1, 1, conf.header.length).setValues([conf.header]).setFontWeight('bold').setBackground('#f5f0e6');
  }
  return sheet;
}

function appendRow_(type, values) {
  // Текст, що починається з = + - @, Таблиці сприймають як формулу — додаємо апостроф
  const safe = values.map(function (v) {
    return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v;
  });
  getSheet_(type).appendRow(safe);
}

/* =========================================================
   LiqPay
   ========================================================= */

function liqpayKeys_() {
  const p = PropertiesService.getScriptProperties();
  return {
    pub: p.getProperty('LIQPAY_PUBLIC_KEY') || '',
    priv: p.getProperty('LIQPAY_PRIVATE_KEY') || '',
    sandbox: p.getProperty('LIQPAY_SANDBOX') === '1',
  };
}

function rroEnabled_() {
  return PropertiesService.getScriptProperties().getProperty('LIQPAY_RRO') === '1';
}

/** Рядки чека для LiqPay rro_info: [{id, amount, price, cost}]. null, якщо хоч одному товару бракує ID. */
function rroItems_(lines) {
  if (!lines.length || lines.some(function (l) { return !l.rroId || !l.price; })) return null;
  return lines.map(function (l) {
    return { id: l.rroId, amount: l.qty, price: l.price, cost: Math.round(l.price * l.qty * 100) / 100 };
  });
}

function liqpayReady_() {
  const k = liqpayKeys_();
  return Boolean(k.pub && k.priv);
}

/** Підпис LiqPay: base64(sha1(private_key + data + private_key)) */
function liqpaySign_(data, priv) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_1, priv + data + priv, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(digest);
}

/** Підписаний платіж: сайт відправляє ці data + signature формою на www.liqpay.ua/api/3/checkout */
function liqpayForm_(id, total, returnUrl, rro, email) {
  const k = liqpayKeys_();
  const back = isAllowedSite_(returnUrl) ? returnUrl : allowedSites_()[0] + 'cart/';
  const params = {
    public_key: k.pub,
    version: 3,
    action: 'pay',
    amount: Math.round(total * 100) / 100,
    currency: 'UAH',
    description: 'Замовлення № ' + id + ' — Vino Demidi',
    // У LiqPay номер платежу має бути унікальним для кожної спроби, тому додаємо суфікс
    order_id: id + '_' + Date.now().toString(36),
    result_url: back + (back.indexOf('?') === -1 ? '?' : '&') + 'order=' + encodeURIComponent(id),
    server_url: ScriptApp.getService().getUrl(),
    language: 'uk',
  };
  if (k.sandbox) params.sandbox = 1;
  // Фіскальний чек у ПРРО (LiqPay створює його сам після успішної оплати)
  if (rroEnabled_() && rro && rro.length) {
    params.rro_info = { items: rro };
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '')) params.rro_info.delivery_emails = [email];
  }
  const data = Utilities.base64Encode(JSON.stringify(params), Utilities.Charset.UTF_8);
  return { data: data, signature: liqpaySign_(data, k.priv) };
}

/** LiqPay надсилає результат оплати на адресу скрипта (server_url). */
function handleLiqpay_(data, signature) {
  const k = liqpayKeys_();
  if (!k.priv || liqpaySign_(data, k.priv) !== signature) {
    console.warn('LiqPay: невірний підпис');
    return ContentService.createTextOutput('bad signature');
  }
  const p = JSON.parse(Utilities.newBlob(Utilities.base64Decode(data)).getDataAsString('UTF-8'));
  const id = String(p.order_id || '').split('_')[0];
  const st = String(p.status || '');
  const label =
    st === 'success' ? 'Оплачено' :
    st === 'sandbox' ? 'Оплачено (тест)' :
    st === 'failure' || st === 'error' ? 'Помилка оплати' :
    st === 'reversed' ? 'Повернено' : 'Обробляється';

  let message = null;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const row = findOrderRow_(id);
    if (!row) {
      console.warn('LiqPay: замовлення не знайдено ' + id);
      return ContentService.createTextOutput('OK');
    }
    const sheet = getSheet_('order');
    const prev = String(sheet.getRange(row, COL.payStatus).getValue());
    // Не перезаписуємо успішну оплату пізнішими проміжними статусами
    if (prev !== label && !(/^Оплачено/.test(prev) && label === 'Обробляється')) {
      sheet.getRange(row, COL.payment, 1, 2).setValues([[PAY_LABEL.card, label]]);
      if (/^Оплачено/.test(label)) sheet.getRange(row, COL.status).setValue('Оплачено');
      const amount = money_(num_(p.amount)) + ' ₴';
      if (/^Оплачено/.test(label)) message = '✅ <b>Замовлення № ' + esc_(id) + ' оплачено</b>: ' + amount + (st === 'sandbox' ? ' (тестовий платіж)' : '') + sheetLink_();
      else if (label === 'Помилка оплати') message = '⚠️ Оплата замовлення № ' + esc_(id) + ' не пройшла (' + esc_(st) + ').' + sheetLink_();
      else if (label === 'Повернено') message = '↩️ Оплату замовлення № ' + esc_(id) + ' повернено: ' + amount + sheetLink_();
    }
  } finally {
    lock.releaseLock();
  }
  if (message) {
    try {
      sendTelegram_(message);
    } catch (err) {
      console.error('Telegram error: ' + err);
    }
  }
  return ContentService.createTextOutput('OK');
}

/** Статус для сайту: paid | failed | pending | unknown */
function payStatusOf_(id) {
  if (!id) return 'unknown';
  const row = findOrderRow_(id);
  if (!row) return 'unknown';
  const v = String(getSheet_('order').getRange(row, COL.payStatus).getValue());
  if (/^Оплачено/.test(v)) return 'paid';
  if (v === 'Помилка оплати') return 'failed';
  return 'pending';
}

function findOrderRow_(id) {
  if (!id) return 0;
  const sheet = getSheet_('order');
  const last = sheet.getLastRow();
  if (last < 2) return 0;
  const ids = sheet.getRange(2, COL.id, last - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === id) return i + 2;
  return 0;
}

function allowedSites_() {
  const v = PropertiesService.getScriptProperties().getProperty('ALLOWED_SITES');
  const list = v ? v.split(',').map(function (s) { return s.trim(); }).filter(String) : DEFAULT_SITES;
  return list.map(function (s) { return s.replace(/\/?$/, '/'); });
}

function isAllowedSite_(u) {
  return Boolean(u) && allowedSites_().some(function (s) { return u.indexOf(s) === 0; });
}

/** Прайс сайту (prices.json) — лише з дозволених адрес, кеш 10 хв. */
function loadPrices_(u) {
  if (!isAllowedSite_(u)) return null;
  const cache = CacheService.getScriptCache();
  const key = 'prices:' + u;
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  try {
    const res = UrlFetchApp.fetch(u, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    const text = res.getContentText('UTF-8');
    const json = JSON.parse(text);
    cache.put(key, text, 600);
    return json;
  } catch (err) {
    console.error('prices: ' + err);
    return null;
  }
}

/** Чи підтвердила Дія вік покупця (відповідь зберігає сайт: api/diia-callback.php). */
function diiaVerified_(requestId, pricesUrl) {
  if (!/^[a-f0-9-]{36}$/.test(requestId) || !isAllowedSite_(pricesUrl)) return false;
  const root = pricesUrl.replace(/prices\.json.*$/, '');
  try {
    const res = UrlFetchApp.fetch(root + 'api/diia-callback.php?action=status&requestId=' + requestId, { muteHttpExceptions: true });
    const j = JSON.parse(res.getContentText('UTF-8'));
    return Boolean(j && j.status === 'done' && j.success === true);
  } catch (err) {
    console.error('diia: ' + err);
    return false;
  }
}

/* =========================================================
   Telegram
   ========================================================= */

function sendTelegram_(text) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('TELEGRAM_TOKEN');
  const chatId = props.getProperty('TELEGRAM_CHAT_ID');
  if (!token || !chatId) {
    console.warn('TELEGRAM_TOKEN або TELEGRAM_CHAT_ID не задано в Script properties');
    return;
  }
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ chat_id: chatId, text: text, parse_mode: 'HTML', disable_web_page_preview: true }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) throw new Error('Telegram ' + res.getResponseCode() + ': ' + res.getContentText());
}

/* =========================================================
   Перевірка та налаштування з редактора
   ========================================================= */

/** Запустіть у редакторі (▶ Run), щоб перевірити запис у таблицю й повідомлення в Telegram. */
function testOrder() {
  const fake = {
    postData: {
      contents: JSON.stringify({
        type: 'order',
        customer: {
          firstName: 'Тест', lastName: 'Перевірка', phone: '+380501112233', email: 'test@example.com',
          deliveryLabel: 'Нова Пошта — відділення', city: 'Київ', branch: 'Відділення №1', comment: 'Тестове замовлення',
        },
        items: [
          { name: 'Буккеро', qty: 2, price: 950, sum: 1900 },
          { name: 'Каолін', qty: 1, price: 275, sum: 275 },
        ],
        total: 2175,
      }),
    },
  };
  console.log(doPost(fake).getContent());
}

/**
 * Альтернатива ручному додаванню Script properties:
 * впишіть токен і id нижче, запустіть setup() один раз, потім ОБОВʼЯЗКОВО зітріть їх із коду.
 */
function setup() {
  const TOKEN = '';   // ← токен бота
  const CHAT_ID = ''; // ← id групи
  if (!TOKEN || !CHAT_ID) throw new Error('Впишіть TOKEN і CHAT_ID у функції setup()');
  PropertiesService.getScriptProperties().setProperties({ TELEGRAM_TOKEN: TOKEN, TELEGRAM_CHAT_ID: CHAT_ID });
  console.log('Збережено. Тепер зітріть токен і id з коду.');
}

/* =========================================================
   Допоміжні функції
   ========================================================= */

function parseBody_(e) {
  if (e && e.postData && e.postData.contents) {
    try {
      return JSON.parse(e.postData.contents);
    } catch (err) {
      // не JSON — пробуємо звичайні поля форми нижче
    }
  }
  return (e && e.parameter) || {};
}

function str_(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim().slice(0, MAX_LEN);
}

function num_(v) {
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

function money_(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function now_() {
  return Utilities.formatDate(new Date(), TIMEZONE, 'dd.MM.yyyy HH:mm');
}

/** Екранування тексту від користувача для Telegram (parse_mode HTML) */
function esc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function sheetLink_() {
  return '\n<a href="' + SpreadsheetApp.getActiveSpreadsheet().getUrl() + '">📊 Відкрити таблицю</a>';
}

/** Прибирає відсутні необовʼязкові рядки (null); порожні рядки '' лишаються як розриви між блоками */
function compact_(lines) {
  return lines.filter(function (l) { return l !== null && l !== undefined; }).join('\n').replace(/\n{3,}/g, '\n\n');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
