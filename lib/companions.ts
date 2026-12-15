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

/** Begleitung im Formular: App-Nutzer (`userId` + Anzeigename) oder Freitext-Name (`userId` null). */
export interface CompanionChip {
  userId: string | null;
  name: string;
}

/** Chips -> Eingabe fuer Server Actions/Repos (App-Nutzer per ID, Freitext per Name). */
export function chipsToInput(chips: readonly CompanionChip[]): CompanionInput[] {
  return chips.map((c): CompanionInput => (c.userId ? { userId: c.userId } : { name: c.name }));
}

/** Auswahl fuer den Begleitungs-Editor: andere App-Nutzer und frueher genutzte Freitext-Namen. */
export interface CompanionOptions {
  candidates: { id: string; name: string }[];
  suggestions: string[];
}

/**
 * Unbekannte Eingabe (z. B. JSON aus einem Formularfeld) in eine bereinigte Begleitungsliste wandeln.
 * Ungueltige Eintraege werden verworfen; Duplikate, Besitzer und Ueberlaenge entfernt
 * (`normalizeCompanions`). Leere/ungueltige Eingabe ergibt eine leere Liste.
 */
export function parseCompanionInput(raw: unknown, ownerId = ""): CompanionInput[] {
  if (!Array.isArray(raw)) return [];
  const items: CompanionInput[] = [];
  for (const e of raw) {
    if (!e || typeof e !== "object") continue;
    const { userId, name } = e as { userId?: unknown; name?: unknown };
    if (typeof userId === "string" && userId) items.push({ userId: userId.slice(0, 100) });
    else if (typeof name === "string") items.push({ name });
  }
  return normalizeCompanions(items, ownerId);
}

/** JSON-Text (Formularfeld) -> Begleitungsliste; kaputtes JSON ergibt `null`, damit Aufrufer ablehnen koennen. */
export function parseCompanionJson(text: string | null | undefined, ownerId = ""): CompanionInput[] | null {
  if (text == null || !text.trim()) return [];
  try {
    return parseCompanionInput(JSON.parse(text), ownerId);
  } catch {
    return null;
  }
}

/** Begleitung ergaenzen (ohne Doppelte): App-Nutzer ueber die ID, Namen ohne Beachtung der Schreibweise. */
export function addCompanion(list: readonly CompanionChip[], chip: CompanionChip): CompanionChip[] {
  if (list.length >= MAX_COMPANIONS) return [...list];
  if (chip.userId) {
    if (list.some((c) => c.userId === chip.userId)) return [...list];
    return [...list, chip];
  }
  const name = cleanCompanionName(chip.name);
  if (!name) return [...list];
  if (list.some((c) => !c.userId && c.name.toLocaleLowerCase("de") === name.toLocaleLowerCase("de"))) return [...list];
  return [...list, { userId: null, name }];
}
