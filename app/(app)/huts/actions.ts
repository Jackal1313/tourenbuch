"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { parseCompanionJson } from "@/lib/companions";
import { setHutVisitCompanions } from "@/lib/db/repos/companions";
import {
  createCustomHut,
  createVisit,
  deleteCustomHut,
  deleteVisit,
  setOverride,
  updateCustomHut,
  updateVisit,
  type CustomHutInput,
} from "@/lib/db/repos/huts";
import { parseVisitFormData } from "@/lib/hut-visits";
import { isOverrideField, refToSlug, safeWebsite } from "@/lib/hut-utils";
import { requireUser } from "@/lib/session";
import { CUSTOM_HUT_TYPES } from "@/lib/types";

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const num = (min: number, max: number) =>
  z.preprocess((v) => (typeof v === "string" ? Number(v.trim().replace(",", ".")) : v), z.number({ error: "Bitte eine Zahl eingeben." }).min(min).max(max));
const optNum = (min: number, max: number) => z.preprocess(blank, num(min, max).optional());
const optText = (max: number) => z.preprocess(blank, z.string().trim().max(max).optional());

function revalidateHut(ref: string) {
  revalidatePath("/huts");
  revalidatePath(`/huts/${refToSlug(ref)}`);
}

// ---------------------------------------------------------------------------
// Besuche
// ---------------------------------------------------------------------------

/** Besuch anlegen (ohne `visitId`) oder eigenen Besuch aendern. */
export async function saveVisitAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parseVisitFormData(formData);
  if (!parsed.ok) return fail(parsed.message);
  const visitId = String(formData.get("visitId") ?? "");
  // Begleitung am Besuch: fehlt das Feld, bleibt sie unveraendert
  const companionsRaw = formData.get("companions");
  const companions = typeof companionsRaw === "string" ? parseCompanionJson(companionsRaw, user.id) : undefined;
  if (companions === null) return fail("Die Begleitung konnte nicht gelesen werden.");
  const res = visitId ? await updateVisit(user.id, visitId, parsed.input) : await createVisit(user.id, parsed.input);
  if (!res.ok) {
    return fail(
      res.error === "unknown_hut"
        ? "Diese Hütte gibt es nicht."
        : res.error === "tour_forbidden"
          ? "Diese Tour darfst du nicht verknüpfen."
          : "Der Besuch wurde nicht gefunden.",
    );
  }
  if (companions !== undefined && !(await setHutVisitCompanions(user.id, res.visit.id, companions))) {
    return fail("Die Begleitung konnte nicht gespeichert werden.");
  }
  revalidateHut(parsed.input.hutRef);
  return ok(visitId ? "Besuch gespeichert." : "Besuch eingetragen.");
}

export async function deleteVisitAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  await deleteVisit(user.id, String(formData.get("id") ?? ""));
  revalidatePath("/huts");
  const ref = String(formData.get("hutRef") ?? "");
  if (ref) revalidateHut(ref);
}

// ---------------------------------------------------------------------------
// Eigene Huetten
// ---------------------------------------------------------------------------

const customHutSchema = z.object({
  name: z.string().trim().min(1, "Bitte einen Namen eingeben.").max(200),
  lat: num(-90, 90),
  lon: num(-180, 180),
  ele: optNum(0, 9000),
  type: z.enum(CUSTOM_HUT_TYPES),
  mountainRange: optText(200),
  website: z.preprocess(blank, z.string().trim().max(500).optional()),
  notes: optText(4000),
});

function parseCustomHut(formData: FormData): { ok: true; input: CustomHutInput } | { ok: false; message: string } {
  const parsed = customHutSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Bitte die Eingaben prüfen." };
  const v = parsed.data;
  let website: string | null = null;
  if (v.website) {
    website = safeWebsite(v.website);
    if (!website) return { ok: false, message: "Bitte eine gültige Internetadresse angeben." };
  }
  return {
    ok: true,
    input: {
      name: v.name,
      lat: v.lat,
      lon: v.lon,
      ele: v.ele == null ? null : Math.round(v.ele),
      type: v.type,
      mountainRange: v.mountainRange ?? null,
      website,
      notes: v.notes ?? null,
    },
  };
}

/** Eigene Huette anlegen (ohne `id`) oder aendern (Ersteller oder Admin). */
export async function saveCustomHutAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parseCustomHut(formData);
  if (!parsed.ok) return fail(parsed.message);
  const id = String(formData.get("id") ?? "");
  if (id) {
    const row = await updateCustomHut(user, id, parsed.input);
    if (!row) return fail("Diese Hütte gibt es nicht oder du darfst sie nicht ändern.");
    revalidateHut(`custom:${row.id}`);
    redirect(`/huts/${refToSlug(`custom:${row.id}`)}`);
  }
  const row = await createCustomHut(user.id, parsed.input);
  revalidatePath("/huts");
  redirect(`/huts/${refToSlug(`custom:${row.id}`)}`);
}

export async function deleteCustomHutAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const res = await deleteCustomHut(user, id);
  revalidatePath("/huts");
  if (res === "ok") redirect("/huts");
  // Nicht loeschbar (Besuche vorhanden oder keine Berechtigung): zurueck zur Huette
  redirect(`/huts/${refToSlug(`custom:${id}`)}?hinweis=nicht-loeschbar`);
}

// ---------------------------------------------------------------------------
// Korrekturen und Notizen
// ---------------------------------------------------------------------------

/** Korrektur/Notiz setzen; leerer Wert entfernt die Korrektur. */
export async function saveOverrideAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const ref = String(formData.get("hutRef") ?? "");
  const field = String(formData.get("field") ?? "");
  if (!isOverrideField(field)) return fail("Dieses Feld kann nicht korrigiert werden.");
  const raw = formData.get("value");
  const done = await setOverride(user.id, ref, field, typeof raw === "string" ? raw : null);
  if (!done) return fail("Der Wert ist ungültig oder die Hütte unbekannt.");
  revalidateHut(ref);
  return ok(raw ? "Korrektur gespeichert." : "Korrektur entfernt.");
}

export async function clearOverrideAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const ref = String(formData.get("hutRef") ?? "");
  const field = String(formData.get("field") ?? "");
  if (isOverrideField(field)) await setOverride(user.id, ref, field, null);
  revalidateHut(ref);
}
