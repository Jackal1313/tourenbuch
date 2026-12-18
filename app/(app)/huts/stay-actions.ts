"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionState } from "@/lib/action-state";
import {
  acceptStaySuggestions,
  dismissStaySuggestions,
  listDismissedStaySuggestions,
  listStaySuggestions,
  restoreStaySuggestions,
  type StayAcceptResult,
} from "@/lib/db/repos/hut-stays";
import { requireUser } from "@/lib/session";
import { HUT_STAY_KINDS, type HutStayKind } from "@/lib/types";

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "");

const ERRORS: Record<Exclude<StayAcceptResult, { ok: true }>["error"], string> = {
  not_found: "Die Tour wurde nicht gefunden oder du darfst sie nicht ändern.",
  not_available: "Es gibt hier nichts mehr zu übernehmen. Bitte Seite neu laden.",
  nothing_selected: "Bitte mindestens einen Vorschlag auswählen.",
  invalid: "Die Auswahl ist ungültig. Bitte Seite neu laden.",
};

function refresh(tourIds: readonly string[]) {
  revalidatePath("/huts");
  revalidatePath("/huts/open");
  revalidatePath("/tours");
  for (const id of tourIds) revalidatePath(`/tours/${id}`);
}

/** Betroffene Touren (vor der Aktion bestimmen, danach sind die Vorschlaege weg). */
async function toursOf(userId: string, keys: readonly string[]): Promise<string[]> {
  const set = new Set(keys);
  const list = await listStaySuggestions(userId);
  return [...new Set(list.filter((s) => set.has(s.key)).flatMap((s) => s.tours.map((t) => t.id)))];
}

/** Ausgewählte Vorschläge als Besuche im Hüttenbuch eintragen. */
export async function acceptStaySuggestionsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const keys = [...new Set(formData.getAll("pick").map(String))];
  const picks = keys.map((key) => {
    const kind = text(formData, `kind:${key}`);
    const nights = text(formData, `nights:${key}`).trim();
    return {
      key,
      kind: (HUT_STAY_KINDS as readonly string[]).includes(kind) ? (kind as HutStayKind) : ("stop" as const),
      date: text(formData, `date:${key}`) || null,
      nights: nights !== "" && Number.isFinite(Number(nights)) ? Number(nights) : null,
    };
  });
  const tourIds = await toursOf(user.id, keys);
  const res = await acceptStaySuggestions(user.id, picks);
  if (!res.ok) return fail(ERRORS[res.error]);
  refresh(tourIds);
  return ok(`${res.visits} Besuch(e) im Hüttenbuch eingetragen.`);
}

/** Ausgewählte Vorschläge dauerhaft ausblenden. */
export async function dismissStaySuggestionsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const keys = [...new Set(formData.getAll("pick").map(String))];
  if (!keys.length) return fail(ERRORS.nothing_selected);
  const tourIds = await toursOf(user.id, keys);
  const n = await dismissStaySuggestions(user.id, keys);
  if (!n) return fail(ERRORS.not_available);
  refresh(tourIds);
  return ok(`${n} Vorschlag/Vorschläge ausgeblendet.`);
}

/** Abgelehnte Vorschläge wiederherstellen (wieder als offene Vorschläge anzeigen). */
export async function restoreStaySuggestionsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const keys = [...new Set(formData.getAll("pick").map(String))];
  if (!keys.length) return fail(ERRORS.nothing_selected);
  const set = new Set(keys);
  const tourIds = [
    ...new Set((await listDismissedStaySuggestions(user.id)).filter((s) => set.has(s.key)).flatMap((s) => s.tours.map((t) => t.id))),
  ];
  const n = await restoreStaySuggestions(user.id, keys);
  if (!n) return fail(ERRORS.not_available);
  refresh(tourIds);
  return ok(n === 1 ? "Vorschlag wiederhergestellt." : `${n} Vorschläge wiederhergestellt.`);
}
