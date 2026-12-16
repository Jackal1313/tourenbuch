"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { MAX_BATCH_FILES, checkBatchFile, type BatchKind, type BatchRowResult } from "@/lib/batch-import";
import { findOwnDuplicates, saveBatchTours } from "@/lib/batch-save";
import { isIsoDate } from "@/lib/dates";
import { runJobs } from "@/lib/jobs";
import { requireUser } from "@/lib/session";

export type SaveBatchState = { ok: true; results: BatchRowResult[] } | { ok: false; message: string };

/**
 * Sammel-Speichern: `kind` (idea|done), `rows` (JSON-Array) und je Zeile die Datei `file-<i>`.
 * Je Zeile entsteht eine eigene Tour; Fehler einer Zeile brechen die uebrigen nicht ab.
 */
export async function saveBatchAction(formData: FormData): Promise<SaveBatchState> {
  const user = await requireUser();
  const kind: BatchKind = formData.get("kind") === "done" ? "done" : "idea";
  let rows: unknown;
  try {
    rows = JSON.parse(String(formData.get("rows") ?? "[]"));
  } catch {
    return { ok: false, message: "Ungültige Anfrage." };
  }
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, message: "Keine Touren zum Speichern." };
  if (rows.length > MAX_BATCH_FILES) return { ok: false, message: `Höchstens ${MAX_BATCH_FILES} Touren je Durchgang.` };

  const items = [];
  const early: BatchRowResult[] = [];
  const order: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] as { title?: unknown };
    const file = formData.get(`file-${i}`);
    const title = typeof row?.title === "string" ? row.title.slice(0, 200) : "";
    if (!(file instanceof File)) {
      early.push({ index: i, ok: false, error: "Die Datei fehlt.", title });
      continue;
    }
    const err = checkBatchFile(file.name, file.size);
    if (err) {
      early.push({ index: i, ok: false, error: err, title });
      continue;
    }
    items.push({ fileName: file.name, data: await file.arrayBuffer(), row });
    order.push(i);
  }

  const outcome = await saveBatchTours(user.id, kind, items);
  // Ergebnisindizes auf die Eingabepositionen zurueckfuehren
  const results = [...early, ...outcome.results.map((r) => ({ ...r, index: order[r.index]! }))].sort((a, b) => a.index - b.index);

  if (outcome.weatherQueued) {
    after(async () => {
      try {
        await runJobs({ timeBudgetMs: 15_000, batchSize: 3 });
      } catch (e) {
        console.error("[tours] Jobs nach dem Sammel-Speichern fehlgeschlagen", e);
      }
    });
  }
  if (results.some((r) => r.ok)) {
    revalidatePath("/tours");
    revalidatePath("/huts");
  }
  return { ok: true, results };
}

const dupSchema = z
  .array(z.object({ key: z.string().max(60), date: z.string().refine(isIsoDate), distanceM: z.number().positive().max(3_000_000) }))
  .max(MAX_BATCH_FILES);

/** Dublettenhinweis: eigene Touren mit gleichem Datum und aehnlicher Distanz (+-5 %). */
export async function findDuplicatesAction(candidates: unknown): Promise<Record<string, { id: string; title: string; date: string | null }[]>> {
  const user = await requireUser();
  const parsed = dupSchema.safeParse(candidates);
  if (!parsed.success) return {};
  return findOwnDuplicates(user.id, parsed.data);
}
