const { execSync } = require("child_process");

const run = (cmd) => execSync(cmd, { stdio: "inherit" });

try {
  run("npx prisma migrate deploy");
} catch (first) {
  const msg = [first.message, first.stdout, first.stderr].filter(Boolean).join("\n");
  if (!msg.includes("P3009") && !msg.includes("failed migrations")) throw first;
  run("npx prisma migrate resolve --rolled-back 20261217120000_payment_stuck_reset");
  run("npx prisma migrate deploy");
}