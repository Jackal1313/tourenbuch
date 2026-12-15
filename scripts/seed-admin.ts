/**
 * Legt den ersten Admin an (oder macht einen bestehenden Nutzer zum Admin).
 * Nutzung: `npm run db:seed-admin` mit ADMIN_EMAIL in .env.local (bzw. Umgebung).
 * Anmeldung danach ganz normal per Magic Link auf /login.
 */
import { config } from "dotenv";

config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  const raw = process.env.ADMIN_EMAIL;
  if (!raw) throw new Error("ADMIN_EMAIL ist nicht gesetzt");
  // Dynamischer Import, damit dotenv vor dem DB-Client geladen ist.
  const { db, sqlClient } = await import("../lib/db");
  const { users } = await import("../lib/db/schema");
  const { normalizeEmail } = await import("../lib/invite-token");
  const email = normalizeEmail(raw);
  try {
    const [row] = await db
      .insert(users)
      .values({ email, isAdmin: true })
      .onConflictDoUpdate({ target: users.email, set: { isAdmin: true } })
      .returning({ id: users.id, email: users.email });
    console.log(`Admin bereit: ${row.email} (${row.id})`);
  } finally {
    await sqlClient.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
