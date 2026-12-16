"use client";

import { useState } from "react";
import { addCommentAction, savePrivateNoteAction, suggestChangeAction } from "@/app/(app)/huts/actions";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { OVERRIDE_FIELDS, OVERRIDE_LABELS, SUGGEST_FIELDS, type SuggestField } from "@/lib/hut-utils";

/** Private Notiz: nur fuer den eigenen Nutzer sichtbar; leer speichern entfernt sie. */
export function PrivateNoteForm({ hutRef, note }: { hutRef: string; note: string }) {
  return (
    <ActionForm action={savePrivateNoteAction} className="space-y-3" resetOnSuccess={false}>
      {() => (
        <>
          <input type="hidden" name="hutRef" value={hutRef} />
          <Label htmlFor="private-note" className="sr-only">
            Private Notiz
          </Label>
          <Textarea id="private-note" name="value" rows={3} maxLength={4000} defaultValue={note} placeholder="z. B. Hüttenwirt sehr nett, Anreise früh planen" />
          <SubmitButton pendingLabel="Speichern …" variant="outline">
            Notiz speichern
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

/** Kommentar fuer alle Nutzer. */
export function CommentForm({ hutRef }: { hutRef: string }) {
  return (
    <ActionForm action={addCommentAction} className="space-y-3">
      {() => (
        <>
          <input type="hidden" name="hutRef" value={hutRef} />
          <Label htmlFor="comment-body" className="sr-only">
            Kommentar
          </Label>
          <Textarea id="comment-body" name="body" rows={3} maxLength={2000} required placeholder="z. B. Winterraum offen, Wasser nur am Brunnen" />
          <SubmitButton pendingLabel="Senden …" variant="outline">
            Kommentar senden
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

/** Neuen Wert fuer ein Katalogfeld vorschlagen (landet beim Admin zur Pruefung). */
export function SuggestForm({ hutRef }: { hutRef: string }) {
  const [field, setField] = useState<SuggestField>(SUGGEST_FIELDS[0]);
  const type = OVERRIDE_FIELDS[field];
  return (
    <ActionForm action={suggestChangeAction} className="space-y-3">
      {() => (
        <>
          <input type="hidden" name="hutRef" value={hutRef} />
          <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="suggest-field">Feld</Label>
              <NativeSelect id="suggest-field" name="field" value={field} onChange={(e) => setField(e.target.value as SuggestField)}>
                {SUGGEST_FIELDS.map((f) => (
                  <option key={f} value={f}>
                    {OVERRIDE_LABELS[f]}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="suggest-value">Neuer Wert</Label>
              {type === "bool" ? (
                <NativeSelect key={field} id="suggest-value" name="value" defaultValue="true" required>
                  <option value="true">Ja</option>
                  <option value="false">Nein</option>
                </NativeSelect>
              ) : (
                <Input key={field} id="suggest-value" name="value" required type={type === "int" ? "number" : "text"} inputMode={type === "int" ? "numeric" : undefined} maxLength={300} />
              )}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="suggest-reason">Begründung (optional)</Label>
            <Input id="suggest-reason" name="reason" maxLength={1000} placeholder="z. B. laut Website der Hütte" />
          </div>
          <SubmitButton pendingLabel="Senden …" variant="outline">
            Vorschlag senden
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
