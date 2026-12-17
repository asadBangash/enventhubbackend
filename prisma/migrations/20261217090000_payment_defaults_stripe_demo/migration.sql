UPDATE `PlatformSetting`
SET
  `value` = '{"demoEnabled":true,"stripe":{"enabled":true,"publishableKey":"","secretKey":"","webhookSecret":"","currency":"usd","connectEnabled":false},"jazzcash":{"enabled":false,"sandbox":true,"merchantId":"MC00000","password":"sandbox_pp_password","integritySalt":"sandbox_integrity_salt","bankId":"","productId":"","defaultMobile":"03001234567"},"easypaisa":{"enabled":false,"sandbox":true,"storeId":"00000","hashKey":"0123456789ABCDEF","paymentMethod":"MA_PAYMENT","defaultMobile":"03001234567"}}',
  `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `key` = 'payment_gateway_settings';