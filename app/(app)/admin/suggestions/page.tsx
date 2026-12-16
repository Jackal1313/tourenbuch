import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { listOpenSuggestions } from "@/lib/db/repos/huts";
import { formatFieldValue, OVERRIDE_LABELS, refToSlug, type OverrideField } from "@/lib/hut-utils";
import { requireAdmin } from "@/lib/session";
import { decideSuggestionAction } from "../../huts/actions";

export const metadata: Metadata = { title: "Vorschläge" };

export default async function SuggestionsPage() {
  await requireAdmin();
  const items = await listOpenSuggestions();
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold">Änderungsvorschläge</h1>
      <Card>
        <CardHeader>
          <CardTitle>Offen ({items.length})</CardTitle>
          <CardDescription>Übernehmen setzt den Wert für alle Nutzer. Persönliche Werte einzelner Nutzer gehen weiter vor.</CardDescription>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Keine offenen Vorschläge.</p>
          ) : (
            <ul className="space-y-3" data-testid="open-suggestions">
              {items.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                  <div className="min-w-0 space-y-0.5">
                    <p>
                      <Link href={`/huts/${refToSlug(s.hutRef)}`} className="font-medium underline underline-offset-2">
                        {s.hutName}
                      </Link>{" "}
                      · {OVERRIDE_LABELS[s.field as OverrideField] ?? s.field}
                    </p>
                    <p className="break-words">
                      <span className="text-muted-foreground line-through">{formatFieldValue(s.oldValue)}</span> → <strong>{formatFieldValue(s.value)}</strong>
                    </p>
                    {s.reason && <p className="text-muted-foreground">{s.reason}</p>}
                    <p className="text-xs text-muted-foreground">von {s.author}</p>
                  </div>
                  <form action={decideSuggestionAction} className="flex gap-2">
                    <input type="hidden" name="id" value={s.id} />
                    <Button type="submit" name="decision" value="accept" size="sm">
                      Übernehmen
                    </Button>
                    <Button type="submit" name="decision" value="reject" size="sm" variant="outline">
                      Ablehnen
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
