/**
 * Auth.js (next-auth v5): E-Mail-Magic-Link ueber SMTP, Datenbank-Sessions (Drizzle-Adapter).
 *
 * INVITE-ONLY: Es gibt keine offene Registrierung. Der `signIn`-Callback laesst nur
 * - bestehende Nutzer oder
 * - E-Mails mit offener (unbenutzter, nicht widerrufener, nicht abgelaufener) Einladung
 * durch. Beim ersten erfolgreichen Login wird die Einladung atomar verbraucht.
 *
 * Fuer Seiten/Actions nicht direkt `auth()` nutzen, sondern `lib/session.ts`.
 */
import "server-only";
import NextAuth, { type DefaultSession } from "next-auth";
import Nodemailer from "next-auth/providers/nodemailer";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { db } from "./db";
import { accounts, sessions, users, verificationTokens } from "./db/schema";
import { consumeInvitesForEmail, hasOpenInviteForEmail } from "./db/repos/invites";
import { getUserByEmail } from "./db/repos/users";
import { normalizeEmail } from "./invite-token";
import { renderActionMail, sendMail } from "./mail";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      isAdmin: boolean;
      displayName: string | null;
    } & DefaultSession["user"];
  }
  interface User {
    isAdmin?: boolean;
    displayName?: string | null;
  }
}

/** Ziel, wenn eine Anmeldung fuer eine nicht eingeladene Adresse angefordert wird.
 *  Bewusst dieselbe Seite wie bei Erfolg, damit nicht erkennbar ist, welche Adressen existieren. */
const NOT_INVITED_REDIRECT = "/login/check-email";

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: DrizzleAdapter(db, {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
    verificationTokensTable: verificationTokens,
  }),
  session: { strategy: "database", maxAge: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  trustHost: true,
  pages: {
    signIn: "/login",
    verifyRequest: "/login/check-email",
    error: "/login/error",
  },
  providers: [
    Nodemailer({
      // Pflichtfeld des Providers; der Versand laeuft aber ueber `sendVerificationRequest`
      // -> `lib/mail.ts` (SMTP-Env wird erst beim Senden gelesen, der Build braucht sie nicht).
      server: { host: process.env.SMTP_HOST ?? "localhost", port: Number(process.env.SMTP_PORT ?? 25) },
      from: process.env.EMAIL_FROM,
      maxAge: 60 * 60, // Magic Link 1 Stunde gueltig
      normalizeIdentifier: (identifier) => normalizeEmail(identifier),
      async sendVerificationRequest({ identifier, url }) {
        const { html, text } = renderActionMail({
          heading: "Anmelden beim Tourenbuch",
          intro: "Klicke auf den Button, um dich anzumelden. Der Link ist eine Stunde gültig und nur einmal verwendbar.",
          buttonLabel: "Jetzt anmelden",
          url,
        });
        await sendMail({ to: identifier, subject: "Dein Anmeldelink für das Tourenbuch", html, text });
      },
    }),
  ],
  callbacks: {
    async signIn({ user, email }) {
      const address = user.email ? normalizeEmail(user.email) : null;
      if (!address) return false;
      const existing = await getUserByEmail(address);
      if (existing) return true;

      if (email?.verificationRequest) {
        // Schritt 1: Magic Link anfordern -> nur mit offener Einladung verschicken.
        return (await hasOpenInviteForEmail(address)) ? true : NOT_INVITED_REDIRECT;
      }
      // Schritt 2: Link geklickt, Konto wird gleich angelegt -> Einladung verbrauchen.
      return consumeInvitesForEmail(address);
    },
    async session({ session, user }) {
      session.user.id = user.id;
      session.user.isAdmin = Boolean(user.isAdmin);
      session.user.displayName = user.displayName ?? null;
      return session;
    },
  },
  events: {
    async createUser({ user }) {
      // Neue Konten: E-Mail ist durch den Magic Link bestaetigt.
      if (user.email) console.info(`[auth] neues Konto: ${normalizeEmail(user.email)}`);
    },
  },
});
