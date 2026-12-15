"use client";

import { useState } from "react";
import { saveOverrideAction } from "@/app/(app)/huts/actions";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { OVERRIDE_FIELDS, OVERRIDE_LABELS, type OverrideField } from "@/lib/hut-utils";

const FIELDS = Object.keys(OVERRIDE_FIELDS) as OverrideField[];

/** Notiz oder Korrektur zu einer Huette (gilt nur fuer den eigenen Nutzer, ueberlebt jede Katalog-Aktualisierung). Leerer Wert entfernt die Korrektur. */
export function OverrideForm({ hutRef }: { hutRef: string }) {
  const [field, setField] = useState<OverrideField>("notes");
  const type = OVERRIDE_FIELDS[field];
  return (
    <ActionForm action={saveOverrideAction} className="space-y-3">
      {() => (
        <>
          <input type="hidden" name="hutRef" value={hutRef} />
          <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="override-field">Feld</Label>
              <NativeSelect id="override-field" name="field" value={field} onChange={(e) => setField(e.target.value as OverrideField)}>
                {FIELDS.map((f) => (
                  <option key={f} value={f}>
                    {OVERRIDE_LABELS[f]}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="override-value">Neuer Wert</Label>
              {field === "notes" ? (
                <Textarea key={field} id="override-value" name="value" rows={3} maxLength={4000} placeholder="Notiz für alle Nutzer, z. B. Winterraum offen, Wasser nur am Brunnen" />
              ) : type === "bool" ? (
                <NativeSelect key={field} id="override-value" name="value" defaultValue="">
                  <option value="">Korrektur entfernen</option>
                  <option value="true">Ja</option>
                  <option value="false">Nein</option>
                </NativeSelect>
              ) : (
                <Input key={field} id="override-value" name="value" type={type === "int" ? "number" : "text"} inputMode={type === "int" ? "numeric" : undefined} maxLength={300} />
              )}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Leer lassen und speichern entfernt die Korrektur des gewählten Felds.</p>
          <SubmitButton pendingLabel="Speichern …" variant="outline">
            Speichern
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
