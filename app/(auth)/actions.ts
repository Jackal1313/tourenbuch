"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn } from "@/lib/auth";
import { findOpenInviteByToken } from "@/lib/db/repos/invites";

/** Nur relative Pfade innerhalb der App als Ziel nach dem Login zulassen. */
function safeCallbackUrl(value: FormDataEntryValue | null): string {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/tours";
}

async function sendMagicLink(email: string, redirectTo: string) {
  try {
    // redirect:false -> kein Umweg ueber /api/auth/verify-request, die URL bleibt sauber.
    // Nicht eingeladen / Rate-Limit liefern nur eine andere URL zurueck (kein Fehler), das Ziel
    // ist in allen Faellen dieselbe "E-Mail pruefen"-Seite.
    await signIn("nodemailer", { email, redirectTo, redirect: false });
  } catch (err) {
    if (err instanceof AuthError) redirect(`/login/error?error=${encodeURIComponent(err.type)}`);
    throw err;
  }
  redirect("/login/check-email");
}

/** Login-Formular: Magic Link anfordern. Nicht eingeladene Adressen landen ebenfalls
 *  auf "E-Mail pruefen", bekommen aber keine Mail (signIn-Callback in lib/auth.ts). */
export async function requestLoginLinkAction(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) redirect("/login");
  // Rate-Limit sitzt im signIn-Callback (lib/auth.ts) und gilt damit auch fuer die Auth.js-Route.
  await sendMagicLink(email, safeCallbackUrl(formData.get("callbackUrl")));
}

/** Einladung annehmen: Token erneut pruefen und Magic Link an die eingeladene Adresse senden. */
export async function acceptInviteAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const invite = token ? await findOpenInviteByToken(token) : null;
  if (!invite) redirect(`/invite/${encodeURIComponent(token)}`);
  await sendMagicLink(invite.email, "/tours");
}
