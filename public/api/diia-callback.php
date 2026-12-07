<?php
/* =====================================================================
   Vino Demidi — перевірка віку через Дію (сценарій «Валідація віку»).
   Одна адреса для всього: https://demidi.wine/api/diia-callback.php

   GET  ?action=start                → створює запит у Дії, повертає { requestId, deeplink }
   GET  ?action=status&requestId=…   → { status: pending|done|unknown, success: true|false }
   POST (JSON від Дії)               → { requestId, status, success } — результат перевірки

   Ключі НЕ зберігаються в коді: файл api/diia-config.php створює деплой (GitHub Actions)
   із секретів DIIA_ACQUIRER_TOKEN, DIIA_AUTH_TOKEN і змінної DIIA_HOST.
   Дані запитів і службові id лежать у папці diia-data поруч із папкою сайту (поза доступом з вебу).
   Сайт не отримує жодних персональних даних — лише «так/ні».
   ===================================================================== */

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

const MIN_AGE = 18;
const SITE = 'https://demidi.wine/';
const REQUEST_TTL = 172800; // зберігаємо результати 2 доби

function out($data, $code = 200) {
  http_response_code($code);
  echo json_encode($data, JSON_UNESCAPED_UNICODE);
  exit;
}

function cfg() {
  static $c = null;
  if ($c === null) {
    $f = __DIR__ . '/diia-config.php';
    $c = is_file($f) ? (include $f) : [];
    if (!is_array($c)) $c = [];
    // Прибираємо пробіли, лапки й підписи на кшталт «acquirer_token:», якщо їх скопіювали разом із ключем
    foreach (['acquirer', 'auth', 'host'] as $k) {
      $v = trim((string) ($c[$k] ?? ''), " \t\n\r\0\x0B\"'");
      $v = preg_replace('/^(auth_)?acquirer_token\s*[:=]\s*/i', '', $v);
      $c[$k] = trim($v, " \t\n\r\"'");
    }
  }
  return $c;
}

function data_dir() {
  $dir = dirname(__DIR__, 2) . '/diia-data';
  if (!is_dir($dir)) @mkdir($dir, 0700, true);
  if (!is_dir($dir) || !is_writable($dir)) {
    $dir = sys_get_temp_dir() . '/demidi-diia';
    if (!is_dir($dir)) @mkdir($dir, 0700, true);
  }
  return $dir;
}

function valid_id($id) {
  return is_string($id) && preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/', $id);
}

function req_file($id) {
  return data_dir() . '/req-' . $id . '.json';
}

function read_json($f) {
  if (!is_file($f)) return null;
  $j = json_decode((string) @file_get_contents($f), true);
  return is_array($j) ? $j : null;
}

function write_json($f, $data) {
  return @file_put_contents($f, json_encode($data), LOCK_EX) !== false;
}

function uuid4() {
  $b = random_bytes(16);
  $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
  $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
  return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
}

/** HTTP-запит до API Дії. */
function diia($method, $path, $body = null, $auth = null) {
  $host = cfg()['host'] ?? 'api2s.diia.gov.ua';
  $headers = ['Accept: application/json'];
  if ($auth) $headers[] = 'Authorization: ' . $auth;
  if ($body !== null) $headers[] = 'Content-Type: application/json';
  $payload = $body !== null ? json_encode($body, JSON_UNESCAPED_UNICODE) : null;
  $url = 'https://' . $host . $path;

  if (function_exists('curl_init')) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
      CURLOPT_CUSTOMREQUEST => $method,
      CURLOPT_HTTPHEADER => $headers,
      CURLOPT_RETURNTRANSFER => true,
      CURLOPT_TIMEOUT => 20,
    ]);
    if ($payload !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
    $text = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($text === false) throw new Exception('Diia network: ' . $err);
  } else {
    $ctx = stream_context_create(['http' => [
      'method' => $method, 'header' => implode("\r\n", $headers), 'content' => $payload ?? '',
      'timeout' => 20, 'ignore_errors' => true,
    ]]);
    $text = @file_get_contents($url, false, $ctx);
    $code = 0;
    foreach ($http_response_header ?? [] as $h) if (preg_match('#^HTTP/\S+ (\d+)#', $h, $m)) $code = (int) $m[1];
    if ($text === false) throw new Exception('Diia network error');
  }
  $json = json_decode($text, true);
  if ($code >= 400) throw new Exception('Diia ' . $code . ': ' . substr($text, 0, 300));
  return is_array($json) ? $json : [];
}

/** Сесійний токен (діє 2 години, тримаємо 1 год 50 хв). */
function session_token() {
  $f = data_dir() . '/session.json';
  $s = read_json($f);
  $key = md5(json_encode(cfg()));
  if ($s && ($s['key'] ?? '') === $key && ($s['exp'] ?? 0) > time()) return $s['token'];
  $c = cfg();
  $auth = !empty($c['auth']) ? 'Basic ' . $c['auth'] : null;
  $r = diia('GET', '/api/v1/auth/acquirer/' . rawurlencode($c['acquirer']), null, $auth);
  if (empty($r['token'])) throw new Exception('Diia: no session token');
  write_json($f, ['key' => $key, 'token' => $r['token'], 'exp' => time() + 6600]);
  return $r['token'];
}

/** Відділення та оффер «Перевірка віку» створюються один раз і запамʼятовуються. */
function branch_and_offer($token) {
  $c = cfg();
  $f = data_dir() . '/branch-' . md5(($c['host'] ?? '') . ($c['acquirer'] ?? '')) . '.json';
  $s = read_json($f) ?: [];
  $bearer = 'Bearer ' . $token;
  if (empty($s['branch'])) {
    $r = diia('POST', '/api/v2/acquirers/branch', [
      'customFullName' => 'Vino Demidi (ФГ «Димидівське»)',
      'customFullAddress' => 'Київська обл., Обухівський р-н, с. Дибинці, вул. Кирієнка Валерія, 37-А',
      'name' => 'Інтернет-магазин',
      'email' => 'vino.demidi@gmail.com',
      'region' => 'Київська обл.',
      'district' => 'Обухівський р-н',
      'location' => 'с. Дибинці',
      'street' => 'вул. Кирієнка Валерія',
      'house' => '37-А',
      'deliveryTypes' => ['api'],
      'offerRequestType' => 'dynamic',
      'scopes' => ['documentIdentification' => ['age-range']],
    ], $bearer);
    if (empty($r['_id'])) throw new Exception('Diia: branch not created');
    $s['branch'] = $r['_id'];
    write_json($f, $s);
  }
  if (empty($s['offer'])) {
    $r = diia('POST', '/api/v1/acquirers/branch/' . rawurlencode($s['branch']) . '/offer', [
      'name' => 'Перевірка віку',
      'returnLink' => SITE . 'cart/',
      'scopes' => ['documentIdentification' => ['age-range']],
    ], $bearer);
    if (empty($r['_id'])) throw new Exception('Diia: offer not created');
    $s['offer'] = $r['_id'];
    write_json($f, $s);
  }
  return $s;
}

function cleanup() {
  foreach (glob(data_dir() . '/req-*.json') ?: [] as $f) {
    if (filemtime($f) < time() - REQUEST_TTL) @unlink($f);
  }
}

/* ---------- Маршрути ---------- */

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// Результат перевірки від Дії
if ($method === 'POST') {
  $body = json_decode((string) file_get_contents('php://input'), true);
  $id = is_array($body) ? ($body['requestId'] ?? '') : '';
  if (!valid_id($id)) out(['ok' => false, 'error' => 'requestId required'], 400);
  $f = req_file($id);
  $r = read_json($f);
  if (!$r) out(['ok' => false, 'error' => 'unknown requestId'], 404); // приймаємо лише запити, створені сайтом
  if (($r['status'] ?? '') !== 'done') {
    $r['status'] = 'done';
    $r['success'] = ($body['success'] ?? false) === true || ($body['success'] ?? '') === 'true';
    $r['diiaStatus'] = (string) ($body['status'] ?? '');
    $r['doneAt'] = time();
    write_json($f, $r);
  }
  out(['ok' => true]);
}

$action = $_GET['action'] ?? '';

if ($action === 'status') {
  $id = $_GET['requestId'] ?? '';
  if (!valid_id($id)) out(['ok' => false, 'error' => 'bad requestId'], 400);
  $r = read_json(req_file($id));
  if (!$r) out(['ok' => true, 'status' => 'unknown', 'success' => false]);
  out(['ok' => true, 'status' => $r['status'], 'success' => !empty($r['success']), 'doneAt' => $r['doneAt'] ?? null]);
}

if ($action === 'start') {
  $c = cfg();
  if (empty($c['acquirer'])) out(['ok' => false, 'error' => 'not configured'], 503);
  try {
    cleanup();
    $token = session_token();
    $bo = branch_and_offer($token);
    $id = uuid4();
    write_json(req_file($id), ['status' => 'pending', 'created' => time()]);
    $r = diia('POST', '/api/v2/acquirers/branch/' . rawurlencode($bo['branch']) . '/offer-request/dynamic', [
      'offerId' => $bo['offer'],
      'requestId' => $id,
      'returnLink' => SITE . 'cart/?diia=' . $id,
      'processCustomization' => ['minAge' => MIN_AGE],
    ], 'Bearer ' . $token);
    if (empty($r['deeplink'])) throw new Exception('Diia: no deeplink');
    out(['ok' => true, 'requestId' => $id, 'deeplink' => $r['deeplink']]);
  } catch (Throwable $e) {
    error_log('diia: ' . $e->getMessage());
    // Якщо сесійний токен відкликали — наступна спроба отримає новий
    @unlink(data_dir() . '/session.json');
    out(['ok' => false, 'error' => 'diia unavailable', 'detail' => substr($e->getMessage(), 0, 300)], 502);
  }
}

// Діагностика налаштувань без розкриття ключів
if ($action === 'diag') {
  $c = cfg();
  $dec = base64_decode($c['auth'] ?? '', true);
  $parts = $dec !== false ? explode(':', $dec, 2) : [];
  out([
    'ok' => true,
    'host' => $c['host'] ?? null,
    'acquirerLen' => strlen($c['acquirer'] ?? ''),
    'authLen' => strlen($c['auth'] ?? ''),
    'authIsBase64' => $dec !== false,
    'authHasColon' => count($parts) === 2,
    'authPasswordMatchesAcquirer' => count($parts) === 2 && $parts[1] === ($c['acquirer'] ?? ''),
  ]);
}

// Перевірка, що адреса працює
out(['ok' => true, 'service' => 'diia-callback', 'configured' => !empty(cfg()['acquirer'])]);
