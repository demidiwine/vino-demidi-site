/**
 * Vino Demidi — приймання заявок із сайту.
 * Записує замовлення, запитання та підписки в цю Google Таблицю
 * і надсилає сповіщення в Telegram-групу.
 *
 * Налаштування (один раз): Project Settings (⚙️) → Script properties → додати:
 *   TELEGRAM_TOKEN   — токен бота від @BotFather
 *   TELEGRAM_CHAT_ID — id групи (число з мінусом, напр. -1001234567890)
 * Детально — у файлі ІНСТРУКЦІЯ.md.
 */

const TIMEZONE = 'Europe/Kiev';
const MAX_LEN = 2000; // максимальна довжина одного текстового поля

/** Аркуші таблиці та їхні колонки */
const SHEETS = {
  order: {
    name: 'Замовлення',
    header: ['Дата', 'Номер замовлення', 'Імʼя', 'Прізвище', 'Телефон', 'Email', 'Доставка', 'Місто',
      'Відділення/адреса', 'Товари', 'Сума ₴', 'Коментар', 'Статус'],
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

/* =========================================================
   Точки входу веб-застосунку
   ========================================================= */

/** Перевірка, що скрипт опубліковано: відкрийте адресу /exec у браузері — має бути «OK». */
function doGet() {
  return ContentService.createTextOutput('OK');
}

/** Приймає заявку з сайту (JSON у тілі запиту або звичайні поля форми). */
function doPost(e) {
  try {
    const data = parseBody_(e);

    // Пастка для ботів: приховане поле «website» людина не заповнює
    if (str_(data.website)) return json_({ ok: true, id: null });

    const type = str_(data.type);
    if (!SHEETS[type]) return json_({ ok: false, error: 'unknown type' });

    let result;
    const lock = LockService.getScriptLock();
    lock.waitLock(20000); // щоб одночасні заявки не перезаписали одна одну
    try {
      if (type === 'order') result = saveOrder_(data);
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
    return json_({ ok: true, id: result.id || null });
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
  if (!items.length) throw new Error('empty order');

  const id = 'VD-' + Utilities.formatDate(new Date(), TIMEZONE, 'yyMMdd') + '-' +
    Math.floor(1000 + Math.random() * 9000);

  const lines = items.map(function (i) {
    const qty = num_(i.qty);
    const price = num_(i.price);
    const sum = num_(i.sum) || qty * price;
    return { name: str_(i.name), qty: qty, sum: sum };
  });
  const total = num_(data.total) || lines.reduce(function (s, l) { return s + l.sum; }, 0);
  const delivery = str_(c.deliveryLabel) || str_(c.delivery);
  const place = str_(c.branch) || str_(c.address);

  appendRow_('order', [
    now_(), id, str_(c.firstName), str_(c.lastName), phone, str_(c.email), delivery, str_(c.city), place,
    lines.map(function (l) { return l.name + ' × ' + l.qty + ' (' + money_(l.sum) + ' ₴)'; }).join('; '),
    total, str_(c.comment), 'Нове',
  ]);

  const msg = [
    '🍷 <b>Нове замовлення № ' + esc_(id) + '</b>',
    '',
    lines.map(function (l) { return '• ' + esc_(l.name) + ' × ' + l.qty + ' — ' + money_(l.sum) + ' ₴'; }).join('\n'),
    '',
    '💰 <b>Сума: ' + money_(total) + ' ₴</b>',
    '',
    '👤 ' + esc_((str_(c.firstName) + ' ' + str_(c.lastName)).trim()),
    phone ? '📞 ' + esc_(phone) : null,
    str_(c.email) ? '✉️ ' + esc_(str_(c.email)) : null,
    delivery ? '🚚 ' + esc_(delivery) + (str_(c.city) ? ', ' + esc_(str_(c.city)) : '') + (place ? ', ' + esc_(place) : '') : null,
    str_(c.comment) ? '💬 ' + esc_(str_(c.comment)) : null,
    sheetLink_(),
  ];
  return { id: id, message: compact_(msg) };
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
