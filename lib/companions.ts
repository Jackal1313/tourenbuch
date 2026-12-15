/**
 * Begleitung (Tour und Huettenbesuch): Eingabe normalisieren. Rein, client- und serverseitig nutzbar.
 * Ein Eintrag ist entweder ein App-Nutzer (`userId`) oder ein Freitext-Name (`name`).
 */
export type CompanionInput = { userId: string; name?: undefined } | { name: string; userId?: undefined };

export const MAX_COMPANIONS = 30;
export const MAX_COMPANION_NAME = 80;

/** Freitext-Name bereinigen (Leerraum zusammenfassen, kuerzen); leer -> null. */
export function cleanCompanionName(name: string): string | null {
  const n = name.replace(/\s+/g, " ").trim().slice(0, MAX_COMPANION_NAME).trim();
  return n || null;
}

/**
 * Eingaben bereinigen: Besitzer selbst entfernen, App-Nutzer und Namen (ohne Gross-/Kleinschreibung)
 * nur einmal, hoechstens `MAX_COMPANIONS` Eintraege.
 */
export function normalizeCompanions(input: readonly CompanionInput[], ownerId: string): CompanionInput[] {
  const out: CompanionInput[] = [];
  const users = new Set<string>();
  const names = new Set<string>();
  for (const c of input) {
    if (out.length >= MAX_COMPANIONS) break;
    if (c.userId !== undefined) {
      if (typeof c.userId !== "string" || !c.userId || c.userId === ownerId || users.has(c.userId)) continue;
      users.add(c.userId);
      out.push({ userId: c.userId });
    } else if (typeof c.name === "string") {
      const name = cleanCompanionName(c.name);
      if (!name || names.has(name.toLocaleLowerCase("de"))) continue;
      names.add(name.toLocaleLowerCase("de"));
      out.push({ name });
    }
  }
  return out;
}
