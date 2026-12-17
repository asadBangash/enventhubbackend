INSERT INTO `PlatformSetting` (`key`, `value`, `updatedAt`)
VALUES (
  'payment_gateway_settings',
  '{"demoEnabled":true,"stripe":{"enabled":false,"publishableKey":"pk_test_placeholder_replace_me","secretKey":"sk_test_placeholder_replace_me","webhookSecret":"","currency":"usd","connectEnabled":false},"jazzcash":{"enabled":true,"sandbox":true,"merchantId":"MC00000","password":"sandbox_pp_password","integritySalt":"sandbox_integrity_salt","bankId":"","productId":"","defaultMobile":"03001234567"},"easypaisa":{"enabled":true,"sandbox":true,"storeId":"00000","hashKey":"0123456789ABCDEF","paymentMethod":"MA_PAYMENT","defaultMobile":"03001234567"}}',
  CURRENT_TIMESTAMP(3)
)
ON DUPLICATE KEY UPDATE
  `value` = VALUES(`value`),
  `updatedAt` = VALUES(`updatedAt`);