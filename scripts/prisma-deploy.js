const { execSync } = require("child_process");

const run = (cmd) => execSync(cmd, { stdio: "inherit" });

try {
  run("npx prisma migrate deploy");
} catch {
  try {
    run("npx prisma migrate resolve --rolled-back 20261217120000_payment_stuck_reset");
  } catch {
    /* already resolved */
  }
  run("npx prisma migrate deploy");
}