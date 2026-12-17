-- Turn off placeholder JazzCash/EasyPaisa so checkout prefers Stripe demo.
UPDATE `PlatformSetting`
SET
  `value` = JSON_SET(
    `value`,
    '$.jazzcash.enabled', CAST(false AS JSON),
    '$.easypaisa.enabled', CAST(false AS JSON)
  ),
  `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `key` = 'payment_gateway_settings'
  AND JSON_EXTRACT(`value`, '$.jazzcash.merchantId') = 'MC00000';

-- Unblock buyers stuck after an abandoned JazzCash/EasyPaisa attempt.
UPDATE `Payment`
SET `status` = 'FAILED'
WHERE `status` = 'PROCESSING';