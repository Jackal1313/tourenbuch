"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionState } from "@/lib/action-state";
import {
  acceptTrackHutSuggestions,
  confirmTourHutVisits,
  dismissHutSuggestions,
  type HutSuggestionResult,
} from "@/lib/db/repos/tour-huts";
import { requireUser } from "@/lib/session";
import { HUT_STAY_KINDS, type HutStayKind } from "@/lib/types";

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "");

function refresh(tourId: string) {
  revalidatePath(`/tours/${tourId}`);
  revalidatePath("/tours");
  revalidatePath("/huts");
}

const ERRORS: Record<Exclude<HutSuggestionResult, { ok: true }>["error"], string> = {
  not_found: "Die Tour wurde nicht gefunden oder du darfst sie nicht ändern.",
  not_available: "Es gibt hier nichts mehr zu übernehmen. Bitte Seite neu laden.",
  nothing_selected: "Bitte mindestens eine Hütte auswählen.",
  invalid: "Die Auswahl ist ungültig. Bitte Seite neu laden.",
};

/** Hütten am Track übernehmen (tour_huts, bei gemachten Touren zusätzlich Besuche im Hüttenbuch). */
export async function acceptHutSuggestionsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const tourId = text(formData, "tourId");
  const refs = [...new Set(formData.getAll("pick").map(String))];
  const picks = refs.map((ref) => {
    const kind = text(formData, `kind:${ref}`);
    return {
      ref,
      kind: (HUT_STAY_KINDS as readonly string[]).includes(kind) ? (kind as HutStayKind) : ("stop" as const),
      date: text(formData, `date:${ref}`) || null,
    };
  });
  const res = await acceptTrackHutSuggestions(user.id, tourId, picks);
  if (!res.ok) return fail(ERRORS[res.error]);
  refresh(tourId);
  return ok(res.visits > 0 ? `${res.huts} Hütte(n) übernommen, ${res.visits} Besuch(e) eingetragen.` : `${res.huts} Hütte(n) übernommen.`);
}

/** Besuche für Hütten der Tour bestätigen (nach "Als gemacht markieren"). */
export async function confirmHutVisitsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const tourId = text(formData, "tourId");
  const refs = [...new Set(formData.getAll("pick").map(String))];
  const res = await confirmTourHutVisits(
    user.id,
    tourId,
    refs.map((ref) => ({ ref, date: text(formData, `date:${ref}`) || null })),
  );
  if (!res.ok) return fail(ERRORS[res.error]);
  refresh(tourId);
  return ok(`${res.visits} Besuch(e) im Hüttenbuch eingetragen.`);
}

/** "Keine davon": Vorschläge dauerhaft ausblenden. */
export async function dismissHutSuggestionsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const tourId = text(formData, "tourId");
  if (!(await dismissHutSuggestions(user.id, tourId))) return fail("Die Tour wurde nicht gefunden oder du darfst sie nicht ändern.");
  refresh(tourId);
  return ok("Vorschläge ausgeblendet.");
}
