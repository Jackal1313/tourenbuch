"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn } from "@/lib/auth";
import { findOpenInviteByToken } from "@/lib/db/repos/invites";
import { clientIp, hitAll } from "@/lib/rate-limit";

/**
 * Missbrauchsschutz: Bots oder Tippfehler-Schleifen sollen weder das Brevo-Kontingent
 * (300 Mails/Tag) noch Datenbank-Zugriffe aufbrauchen. Bei Ueberschreitung gibt es
 * dieselbe "E-Mail pruefen"-Seite, aber keine Mail (verraet nichts ueber Konten).
 */
async function loginAllowed(email: string): Promise<boolean> {
  const ip = await clientIp();
  return hitAll([
    { key: `login:ip:${ip}`, limit: 10, windowSec: 60 * 60 },
    { key: `login:email:${email.toLowerCase()}`, limit: 3, windowSec: 15 * 60 },
    { key: "login:global", limit: 100, windowSec: 24 * 60 * 60 },
  ]);
}

/** Nur relative Pfade innerhalb der App als Ziel nach dem Login zulassen. */
function safeCallbackUrl(value: FormDataEntryValue | null): string {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/tours";
}

async function sendMagicLink(email: string, redirectTo: string) {
  try {
    await signIn("nodemailer", { email, redirectTo });
  } catch (err) {
    // signIn beendet mit einem Redirect (wird weitergeworfen); nur Auth-Fehler abfangen.
    if (err instanceof AuthError) redirect(`/login/error?error=${encodeURIComponent(err.type)}`);
    throw err;
  }
}

/** Login-Formular: Magic Link anfordern. Nicht eingeladene Adressen landen ebenfalls
 *  auf "E-Mail pruefen", bekommen aber keine Mail (signIn-Callback in lib/auth.ts). */
export async function requestLoginLinkAction(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) redirect("/login");
  if (!(await loginAllowed(email))) redirect("/login/check-email");
  await sendMagicLink(email, safeCallbackUrl(formData.get("callbackUrl")));
}

/** Einladung annehmen: Token erneut pruefen und Magic Link an die eingeladene Adresse senden. */
export async function acceptInviteAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const invite = token ? await findOpenInviteByToken(token) : null;
  if (!invite) redirect(`/invite/${encodeURIComponent(token)}`);
  if (!(await loginAllowed(invite.email))) redirect("/login/check-email");
  await sendMagicLink(invite.email, "/tours");
}
