/**
 * Serverseitige Umgebungsvariablen, validiert beim ersten Zugriff (nicht beim Build).
 * Neue Variablen: hier ergaenzen + `.env.example` + README.
 */
import "server-only";
import { z } from "zod";

const boolish = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((v) => v === true || v === "true" || v === "1");

const schema = z.object({
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(16),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: boolish,
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  EMAIL_FROM: z.string().min(3),
  JOBS_SECRET: z.string().min(16).optional(),
});

export type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | undefined;

export function env(): ServerEnv {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new Error(`Ungueltige Umgebungsvariablen: ${issues}`);
    }
    cached = parsed.data;
  }
  return cached;
}

/** Absolute URL zu einem Pfad der App (fuer Links in E-Mails). */
export function appUrl(path = "/"): string {
  return new URL(path, env().APP_URL).toString();
}
