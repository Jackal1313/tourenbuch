/**
 * Einladungen: anlegen + per E-Mail verschicken.
 *
 * Ablauf (invite-only):
 * 1. Admin legt Einladung an -> Mail mit Link `/invite/<token>` (Token nur im Link, DB speichert SHA-256).
 * 2. Eingeladene Person oeffnet den Link -> Seite prueft Token und fordert einen Magic Link
 *    fuer genau diese E-Mail an (Auth.js Nodemailer-Provider).
 * 3. `signIn`-Callback (`lib/auth.ts`) erlaubt nur bestehende Nutzer oder E-Mails mit offener
 *    Einladung; beim ersten erfolgreichen Login wird die Einladung atomar als benutzt markiert.
 */
import "server-only";
import { appUrl } from "./env";
import { generateInviteToken, INVITE_TTL_DAYS, normalizeLoginIdentifier } from "./invite-token";
import { renderActionMail, sendMail } from "./mail";
import { replaceOpenInvite } from "./db/repos/invites";
import { getUserByEmail } from "./db/repos/users";

export type InviteResult = { ok: true; email: string } | { ok: false; error: string };

export async function inviteUser(rawEmail: string, invitedBy: string): Promise<InviteResult> {
  let email: string;
  try {
    // gleiche Regeln wie beim Login (genau eine einfache Adresse, keine Mehrfach-Empfaenger)
    email = normalizeLoginIdentifier(rawEmail);
  } catch {
    return { ok: false, error: "Bitte eine gültige E-Mail-Adresse angeben." };
  }
  if (await getUserByEmail(email)) return { ok: false, error: "Für diese E-Mail gibt es bereits ein Konto." };

  // Nur eine offene Einladung je Adresse: alte widerrufen, neue anlegen.
  const token = generateInviteToken();
  await replaceOpenInvite({ email, token, invitedBy });

  const url = appUrl(`/invite/${token}`);
  const { html, text } = renderActionMail({
    heading: "Du bist zum Tourenbuch eingeladen",
    intro: `Über den Button kannst du die Einladung annehmen und dich anmelden. Der Link ist ${INVITE_TTL_DAYS} Tage gültig.`,
    buttonLabel: "Einladung annehmen",
    url,
  });
  await sendMail({ to: email, subject: "Einladung zum Tourenbuch", html, text });
  return { ok: true, email };
}
