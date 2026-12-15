"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FileUpIcon, LoaderCircleIcon, UploadIcon } from "lucide-react";
import { findDuplicatesAction, saveBatchAction } from "@/app/(app)/tours/add/actions";
import { Button } from "@/components/ui/button";
import { firstInvalidDeInput } from "@/components/ui/de-date-time-input";
import { chipsToInput } from "@/lib/companions";
import {
  checkBatchFile,
  findBatchInternalDuplicates,
  limitBatchFiles,
  MAX_BATCH_FILES,
  suggestTitle,
  type BatchKind,
} from "@/lib/batch-import";
import { useCompanionOptions } from "./companion-editor";
import { newKey } from "./form-types";
import { BatchReviewRow, distanceMOf, rowProblem, type BatchPreview, type BatchRowData } from "./batch-review-row";

const FILE_ACCEPT = ".gpx,.fit,.gz,application/gpx+xml";

/**
 * GPX/FIT mehrfach hochladen: je Datei sequenziell lesen (`/api/tours/parse-track`), Review-Tabelle,
 * dann je Zeile eine Tour speichern (eine Server Action je Zeile, Teil-Fehler stoppen den Rest nicht).
 */
export function BatchUpload({ kind }: { kind: BatchKind }) {
  const [rows, setRows] = useState<BatchRowData[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(null);
  const companionOptions = useCompanionOptions(kind === "done" && rows.length > 0);
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  const patch = useCallback((key: string, p: Partial<BatchRowData>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r))), []);

  const parseRow = useCallback(
    async (key: string, file: File) => {
      patch(key, { state: "parsing" });
      try {
        const body = new FormData();
        body.set("file", file);
        const res = await fetch("/api/tours/parse-track", { method: "POST", body });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          patch(key, { state: "error", error: json.error ?? "Die Datei konnte nicht gelesen werden." });
          return;
        }
        const p = json as BatchPreview;
        patch(key, {
          state: "ready",
          preview: p,
          title: suggestTitle(p.title, file.name, p.peaks.map((x) => x.name)),
          // Gemacht: Datum aus der GPX-Zeit (Pflicht); Idee: leer lassen
          date: kind === "done" ? (p.date ?? "") : "",
        });
      } catch {
        patch(key, { state: "error", error: "Die Datei konnte nicht hochgeladen werden." });
      }
    },
    [kind, patch],
  );

  function addFiles(list: FileList | File[]) {
    const files = Array.from(list);
    if (!files.length) return;
    const { accepted, skipped } = limitBatchFiles(files, rowsRef.current.length);
    setNotice(skipped > 0 ? `Höchstens ${MAX_BATCH_FILES} Dateien je Durchgang: ${skipped} ${skipped === 1 ? "Datei wurde" : "Dateien wurden"} nicht übernommen.` : null);
    const fresh: BatchRowData[] = accepted.map((file) => {
      const err = checkBatchFile(file.name, file.size);
      return {
        key: newKey(),
        file,
        state: err ? "error" : "queued",
        error: err ?? undefined,
        selected: true,
        title: "",
        date: "",
        type: "mountain_hike",
        pickedPeaks: [],
        pickedHuts: [],
        companions: [],
        serverDuplicates: [],
      };
    });
    setRows((rs) => [...rs, ...fresh]);
    for (const r of fresh) {
      if (r.state === "queued") queue.current = queue.current.then(() => parseRow(r.key, r.file));
    }
  }

  // Dublettenabfrage (Server), sobald Datum und Distanz einer gelesenen Zeile feststehen oder sich aendern
  const dupKey = (r: BatchRowData) => (r.date && distanceMOf(r) ? `${r.date}|${distanceMOf(r)}` : "");
  const pendingDupSig = rows
    .filter((r) => (r.state === "ready" || r.state === "failed") && dupKey(r) !== (r.checkedKey ?? ""))
    .map((r) => `${r.key}=${dupKey(r)}`)
    .join(";");
  useEffect(() => {
    if (!pendingDupSig) return;
    const todo = rowsRef.current.filter((r) => (r.state === "ready" || r.state === "failed") && dupKey(r) !== (r.checkedKey ?? ""));
    const cands = todo.filter((r) => dupKey(r)).map((r) => ({ key: r.key, date: r.date, distanceM: distanceMOf(r)! }));
    let cancelled = false;
    (async () => {
      let found: Awaited<ReturnType<typeof findDuplicatesAction>> = {};
      if (cands.length) {
        try {
          found = await findDuplicatesAction(cands);
        } catch {
          found = {};
        }
      }
      if (cancelled) return;
      setRows((rs) =>
        rs.map((r) => {
          const t = todo.find((x) => x.key === r.key);
          return t ? { ...r, checkedKey: dupKey(t), serverDuplicates: found[r.key] ?? [] } : r;
        }),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [pendingDupSig]);

  const internal = findBatchInternalDuplicates(
    rows.filter((r) => r.state === "ready" || r.state === "failed").map((r) => ({ key: r.key, date: r.date || null, distanceM: distanceMOf(r) })),
  );
  const titleOf = (key: string) => rows.find((r) => r.key === key)?.title || "ohne Titel";

  const reading = rows.some((r) => r.state === "queued" || r.state === "parsing");
  const open = rows.filter((r) => (r.state === "ready" || r.state === "failed") && r.selected);
  const blocking = open.filter((r) => rowProblem(r, kind));
  const savedCount = rows.filter((r) => r.state === "saved").length;
  const failedCount = rows.filter((r) => r.state === "failed").length;
  const finished = rows.length > 0 && !reading && !saving && open.length === 0 && savedCount > 0;

  async function saveAll() {
    const bad = formRef.current ? firstInvalidDeInput(formRef.current) : null;
    if (bad) {
      bad.focus();
      bad.reportValidity();
      return;
    }
    const todo = rowsRef.current.filter((r) => (r.state === "ready" || r.state === "failed") && r.selected && !rowProblem(r, kind));
    if (!todo.length) return;
    setSaving({ done: 0, total: todo.length });
    let done = 0;
    for (const r of todo) {
      patch(r.key, { state: "saving", error: undefined });
      const p = r.preview!;
      const payload = {
        title: r.title.trim(),
        date: r.date || null,
        type: r.type,
        peaks: p.peaks.filter((x) => r.pickedPeaks.includes(x.osmId)).map((x) => ({ osmId: x.osmId, name: x.name, ele: x.ele })),
        huts: p.huts.filter((h) => r.pickedHuts.includes(h.ref)).map((h) => ({ ref: h.ref })),
        companions: kind === "done" ? chipsToInput(r.companions) : [],
      };
      const fd = new FormData();
      fd.set("kind", kind);
      fd.set("rows", JSON.stringify([payload]));
      fd.set("file-0", r.file);
      try {
        const res = await saveBatchAction(fd);
        const first = res.ok ? res.results[0] : undefined;
        if (first?.ok) patch(r.key, { state: "saved", tourId: first.tourId });
        else patch(r.key, { state: "failed", error: first ? first.error : res.ok ? "Unbekannter Fehler." : res.message });
      } catch {
        patch(r.key, { state: "failed", error: "Die Tour konnte nicht gespeichert werden (Verbindung?)." });
      }
      setSaving({ done: ++done, total: todo.length });
    }
    setSaving(null);
  }

  return (
    <form ref={formRef} onSubmit={(e) => e.preventDefault()} noValidate className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
        className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${dragging ? "border-latsche bg-latsche/10" : "border-border"}`}
      >
        <UploadIcon className="mx-auto size-6 text-muted-foreground" aria-hidden />
        <p className="mt-2 text-sm">GPX- oder FIT-Dateien hierher ziehen oder auswählen (bis zu {MAX_BATCH_FILES}, je bis 15 MB).</p>
        <input
          ref={inputRef}
          id="batch-files"
          type="file"
          multiple
          accept={FILE_ACCEPT}
          className="sr-only"
          aria-label="GPX- oder FIT-Dateien"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <Button type="button" variant="outline" className="mt-3" onClick={() => inputRef.current?.click()} disabled={Boolean(saving)}>
          <FileUpIcon aria-hidden /> Dateien wählen
        </Button>
      </div>
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}

      {rows.length > 0 && (
        <>
          {reading && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <LoaderCircleIcon className="size-4 animate-spin" aria-hidden />
              Lese Datei {Math.min(rows.filter((r) => r.state !== "queued" && r.state !== "parsing").length + 1, rows.length)} von {rows.length} …
            </p>
          )}
          <ul className="space-y-3">
            {rows.map((r) => (
              <BatchReviewRow
                key={r.key}
                row={r}
                kind={kind}
                disabled={Boolean(saving)}
                internalDuplicates={(internal.get(r.key) ?? []).map(titleOf)}
                onChange={(p) => patch(r.key, p)}
                onRemove={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                options={companionOptions}
                onApplyCompanionsToAll={() =>
                  setRows((rs) => rs.map((x) => (x.key !== r.key && (x.state === "ready" || x.state === "failed") ? { ...x, companions: r.companions } : x)))
                }
              />
            ))}
          </ul>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={saveAll} disabled={reading || Boolean(saving) || open.length === 0 || blocking.length > 0}>
              {saving ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : null}
              {saving ? `Speichere ${saving.done + 1} von ${saving.total} …` : `Alle speichern (${open.length})`}
            </Button>
            {blocking.length > 0 && !saving && (
              <span className="text-sm text-destructive">
                {blocking.length} {blocking.length === 1 ? "Zeile braucht" : "Zeilen brauchen"} noch {kind === "done" ? "Titel und Datum" : "einen Titel"}.
              </span>
            )}
          </div>
          {(savedCount > 0 || failedCount > 0) && !saving && (
            <p role="status" className="text-sm">
              {savedCount > 0 && <span>{savedCount} {savedCount === 1 ? "Tour gespeichert" : "Touren gespeichert"}. </span>}
              {failedCount > 0 && <span className="text-destructive">{failedCount} fehlgeschlagen, bitte erneut speichern oder entfernen. </span>}
              {finished && (
                <Link href="/tours" className="underline">
                  Zu den Touren
                </Link>
              )}
            </p>
          )}
        </>
      )}
    </form>
  );
}
