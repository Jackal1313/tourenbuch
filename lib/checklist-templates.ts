/**
 * Packlisten-Vorlagen je Tourtyp (Vorschlag; der Nutzer uebernimmt und aendert frei).
 * Rein, siehe tests/unit/checklist-templates.test.ts.
 */
import type { TourType } from "./types";

const BASIS = ["Rucksack", "Trinkflasche / Trinkblase", "Brotzeit / Proviant", "Erste-Hilfe-Set", "Handy (geladen)", "Sonnenschutz (Creme, Brille, Kappe)", "Regenjacke", "Wanderkarte / Offline-Karte"];
const WANDERN = ["Wanderschuhe", "Wanderstöcke", "Ersatz-Shirt", "Mütze und Handschuhe", "Stirnlampe", "Biwaksack / Rettungsdecke"];
const KLETTERN = ["Helm", "Klettergurt", "Kletterset / Klettersteigset", "Seil", "Express- und Bandschlingen", "Schraubkarabiner", "Sicherungsgerät"];
const WINTER = ["Lawinen-Notfallausrüstung (LVS, Schaufel, Sonde)", "Skibrille", "Warme Handschuhe (Ersatzpaar)", "Daunenjacke", "Thermosflasche mit Tee"];

export const CHECKLIST_TEMPLATES: Record<TourType, string[]> = {
  hike: [...BASIS, "Wanderschuhe", "Wanderstöcke"],
  mountain_hike: [...BASIS, ...WANDERN],
  via_ferrata: [...BASIS, ...WANDERN, "Klettersteigset", "Helm", "Klettersteig-Handschuhe", "Klettergurt"],
  alpine: [...BASIS, ...WANDERN, "Helm", "Klettergurt", "Seil", "Steigeisen", "Eispickel", "Gletscherbrille", "Hüttenschlafsack", "Gaskocher / Verpflegung", "Ausweis / Alpenvereinskarte"],
  ski_tour: [...BASIS, ...WINTER, "Tourenski mit Bindung", "Felle", "Skischuhe", "Skistöcke", "Harscheisen", "Skihelm"],
  snowshoe: [...BASIS, ...WINTER, "Schneeschuhe", "Teleskopstöcke", "Gamaschen", "Winterwanderschuhe"],
  ice_climbing: [...BASIS, ...KLETTERN, "Eisgeräte", "Steigeisen", "Eisschrauben", "Warme Handschuhe (Ersatzpaar)"],
  climbing: [...BASIS, ...KLETTERN, "Kletterschuhe", "Chalkbag", "Zustiegsschuhe"],
  trail_run: ["Trailrunning-Schuhe", "Laufweste / Gürtel", "Trinkflasche / Softflask", "Riegel / Gels", "Windjacke", "Handy (geladen)", "Stirnlampe", "Erste-Hilfe-Set"],
  bike: ["Fahrrad / MTB", "Helm", "Ersatzschlauch und Pumpe", "Multitool", "Trinkflasche", "Handschuhe", "Regenjacke", "Handy (geladen)", "Erste-Hilfe-Set"],
  other: BASIS,
};

/** Vorlage fuer den Tourtyp, ohne Dubletten (Gross-/Kleinschreibung egal). */
export function checklistTemplate(type: string): string[] {
  const list = CHECKLIST_TEMPLATES[type as TourType] ?? CHECKLIST_TEMPLATES.other;
  const seen = new Set<string>();
  return list.filter((t) => {
    const k = t.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Vorlagenpunkte, die in `existing` noch nicht vorkommen. */
export function missingTemplateItems(type: string, existing: readonly string[]): string[] {
  const have = new Set(existing.map((t) => t.trim().toLowerCase()));
  return checklistTemplate(type).filter((t) => !have.has(t.toLowerCase()));
}
