/**
 * Seed categories + admin using mysql2 (no Prisma query engine).
 * Use on Hostinger when `npx prisma db seed` panics (Node 24 / engine issues).
 *
 * Usage: node prisma/seed-sql.js
 * Requires: DATABASE_URL in .env
 */
require("dotenv").config();
const bcrypt = require("bcryptjs");
const mysql = require("mysql2/promise");

function parseDatabaseUrl(url) {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: Number(parsed.port) || 3306,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: parsed.pathname.replace(/^\//, ""),
  };
}

const serviceCategories = [
  { name: "Catering", slug: "catering" },
  { name: "Decoration", slug: "decoration" },
  { name: "Lighting", slug: "lighting" },
  { name: "Sound Systems", slug: "sound-systems" },
  { name: "Photography", slug: "photography" },
  { name: "Videography", slug: "videography" },
];

const eventCategories = ["Wedding", "Corporate", "Birthday", "Conference", "Concert", "Exhibition"].map((name) => ({
  name,
  slug: name.toLowerCase(),
}));

async function upsertCategory(conn, { name, slug, type }) {
  await conn.execute(
    `INSERT INTO Category (name, slug, type, createdAt)
     VALUES (?, ?, ?, NOW(3))
     ON DUPLICATE KEY UPDATE name = VALUES(name), type = VALUES(type)`,
    [name, slug, type]
  );
}

async function main() {
  const cfg = parseDatabaseUrl(process.env.DATABASE_URL);
  const conn = await mysql.createConnection(cfg);

  for (const c of serviceCategories) {
    await upsertCategory(conn, { ...c, type: "service" });
  }
  for (const c of eventCategories) {
    await upsertCategory(conn, { ...c, type: "event" });
  }

  const email = process.env.ADMIN_EMAIL || "admin@eventhub.pk";
  const passwordHash = await bcrypt.hash(process.env.ADMIN_PASSWORD || "Admin@12345", 12);
  const [rows] = await conn.execute("SELECT id FROM User WHERE email = ? LIMIT 1", [email]);
  if (rows.length === 0) {
    await conn.execute(
      `INSERT INTO User (name, email, passwordHash, role, status, createdAt, updatedAt)
       VALUES (?, ?, ?, 'admin', 'active', NOW(3), NOW(3))`,
      ["EventHub Admin", email, passwordHash]
    );
  }

  await conn.end();
  console.log("seed-sql finished: categories and admin are ready.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});