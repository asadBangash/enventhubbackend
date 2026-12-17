-- Unblock buyers stuck after an abandoned JazzCash/EasyPaisa attempt (MariaDB-compatible).
UPDATE `Payment`
SET `status` = 'FAILED'
WHERE `status` = 'PROCESSING';