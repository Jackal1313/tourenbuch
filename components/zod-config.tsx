"use client";

import { z } from "zod";

// Zod probt sonst per `Function("")`, ob JIT erlaubt ist; unter strenger CSP (kein 'unsafe-eval')
// meldet der Browser dabei einen Verstoss, obwohl der Fehler abgefangen wird.
z.config({ jitless: true });

export function ZodConfig() {
  return null;
}
