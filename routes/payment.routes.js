const express = require("express");
const controller = require("../controllers/payment.controller");
const gateway = require("../controllers/paymentGateway.controller");
const validate = require("../middleware/validate");
const authenticate = require("../middleware/authenticate");
const authorize = require("../middleware/authorize");
const { createPaymentSchema, checkoutPaymentSchema, confirmSessionSchema } = require("../validators/booking.validator");

const router = express.Router();

router.all("/jazzcash/callback", gateway.jazzcashCallback);
router.all("/easypaisa/callback", gateway.easypaisaCallback);

router.get("/config", authenticate, authorize("buyer", "seller", "admin"), controller.config);

router.post(
  "/checkout",
  authenticate,
  authorize("buyer"),
  validate(checkoutPaymentSchema),
  controller.createCheckout
);

router.post(
  "/jazzcash/checkout",
  authenticate,
  authorize("buyer"),
  validate(checkoutPaymentSchema),
  gateway.startJazzCash
);

router.post(
  "/easypaisa/checkout",
  authenticate,
  authorize("buyer"),
  validate(checkoutPaymentSchema),
  gateway.startEasyPaisa
);

router.post(
  "/confirm-session",
  authenticate,
  authorize("buyer"),
  validate(confirmSessionSchema),
  controller.confirmSession
);

router.post(
  "/abandon",
  authenticate,
  authorize("buyer"),
  validate(checkoutPaymentSchema),
  controller.abandonPayment
);

router.post("/", authenticate, authorize("buyer"), validate(createPaymentSchema), controller.createDemo);

module.exports = router;