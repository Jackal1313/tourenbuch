/**
 * Gemeinsame E2E-Konstanten. Die E2E-Umgebung ist komplett eigenstaendig:
 * eigene Datenbank (`tourenbuch_e2e`), eigener Port, Mailpit nur zum Auslesen der Magic Links.
 * Alle Werte lassen sich per Umgebungsvariable ueberschreiben (CI). Keine echten Secrets.
 */
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
export const BASE_URL = `http://localhost:${E2E_PORT}`;

export const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL ?? "postgres://tourenbuch:tourenbuch@localhost:5433/tourenbuch_e2e";
export const MAILPIT_API = process.env.E2E_MAILPIT_API ?? "http://localhost:8025/api/v1";
export const SMTP_HOST = process.env.E2E_SMTP_HOST ?? "localhost";
export const SMTP_PORT = process.env.E2E_SMTP_PORT ?? "1025";

export const ADMIN_EMAIL = "e2e-admin@example.test";
export const USER_B_EMAIL = "e2e-bea@example.test";
export const NEW_USER_EMAIL = "e2e-neu@example.test";
export const STRANGER_EMAIL = "e2e-fremd@example.test";

export const AUTH_DIR = "tests/e2e/.auth";
export const ADMIN_STATE = `${AUTH_DIR}/admin.json`;
export const USER_B_STATE = `${AUTH_DIR}/user-b.json`;

/** Umgebung fuer den Next-Server (und Setup-Skripte). */
export const SERVER_ENV: Record<string, string> = {
  PORT: String(E2E_PORT),
  APP_URL: BASE_URL,
  AUTH_URL: BASE_URL,
  AUTH_TRUST_HOST: "true",
  AUTH_SECRET: "e2e-only-secret-not-for-production-0123456789",
  JOBS_SECRET: "e2e-only-jobs-secret-0123456789",
  DATABASE_URL: E2E_DATABASE_URL,
  SMTP_HOST,
  SMTP_PORT,
  SMTP_SECURE: "false",
  EMAIL_FROM: "Tourenbuch E2E <tourenbuch@localhost>",
  STORAGE_DRIVER: "fs",
  STORAGE_FS_DIR: ".e2e-blobs",
  // E2E-Tests setzen x-real-ip je Testfall (Rate-Limit je IP)
  TRUST_PROXY_IP: "1",
  NEXT_TELEMETRY_DISABLED: "1",
};
