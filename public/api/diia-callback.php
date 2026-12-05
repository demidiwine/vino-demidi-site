<?php
/* Точка інтеграції Дії (валідація віку): сюди застосунок Дія надсилає результат
   POST {"requestId": "...", "status": "done", "success": true|false}
   Поки інтеграція не налаштована — просто підтверджуємо прийом (200 OK).
   Далі: пересилати результат у Google Apps Script, який зберігає його за requestId. */
header('Content-Type: application/json; charset=utf-8');
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
  echo json_encode(['ok' => true, 'service' => 'diia-callback']);
  exit;
}
$body = json_decode(file_get_contents('php://input'), true);
if (!is_array($body) || empty($body['requestId'])) {
  http_response_code(400);
  echo json_encode(['ok' => false, 'error' => 'requestId required']);
  exit;
}
echo json_encode(['ok' => true]);
