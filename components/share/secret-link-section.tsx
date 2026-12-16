"use client";

import { useEffect, useState, useTransition } from "react";
import { CheckIcon, CopyIcon, LinkIcon } from "lucide-react";
import { toast } from "sonner";
import { createShareLinkAction, listShareLinksAction, revokeShareLinkAction, type ShareLinkDto } from "@/app/(app)/share-actions";
import { Button } from "@/components/ui/button";
import { DateInputDE } from "@/components/ui/de-date-time-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDateDE } from "@/lib/dates";
import type { ShareTarget } from "@/lib/db/repos/shares";

const OPTIONS = [
  { key: "showNotes", label: "Notizen anzeigen" },
  { key: "showPhotos", label: "Fotos anzeigen" },
  { key: "showCompanions", label: "Begleitung anzeigen (nur Namen)" },
  { key: "allowGpx", label: "GPX-Download erlauben" },
] as const;

type Opts = Record<(typeof OPTIONS)[number]["key"], boolean>;
const DEFAULTS: Opts = { showNotes: true, showPhotos: true, showCompanions: false, allowGpx: false };

function describe(l: ShareLinkDto): string {
  const opts = [l.showNotes && "Notizen", l.showPhotos && "Fotos", l.showCompanions && "Begleitung", l.allowGpx && "GPX"].filter(Boolean);
  return `Erstellt am ${formatDateDE(l.createdOn)}${l.expiresOn ? `, gültig bis ${formatDateDE(l.expiresOn)}` : ", unbegrenzt gültig"} · ${opts.length ? opts.join(", ") : "nur Grunddaten"}`;
}

function statusOf(l: ShareLinkDto): string {
  if (l.revoked) return "Widerrufen";
  if (!l.active) return "Abgelaufen";
  return "Aktiv";
}

/**
 * Abschnitt "Geheimer Link" im Teilen-Dialog: Link fuer Aussenstehende (ohne Konto, nur lesend)
 * erzeugen, die Adresse einmalig anzeigen und bestehende Links widerrufen.
 */
export function SecretLinkSection({ target }: { target: ShareTarget }) {
  const [opts, setOpts] = useState<Opts>(DEFAULTS);
  const [expiresOn, setExpiresOn] = useState("");
  const [links, setLinks] = useState<ShareLinkDto[] | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    listShareLinksAction({ kind: target.kind, id: target.id })
      .then((res) => {
        if (cancelled) return;
        if (res.ok) setLinks(res.links);
        else setError(res.message);
      })
      .catch(() => !cancelled && setError("Die Links konnten nicht geladen werden."));
    return () => {
      cancelled = true;
    };
  }, [target.kind, target.id]);

  function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await createShareLinkAction({ target: { kind: target.kind, id: target.id }, ...opts, expiresOn: expiresOn || null });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setCreated(res.url);
      setCopied(false);
      setLinks((cur) => [res.link, ...(cur ?? [])]);
    });
  }

  async function copy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created);
      setCopied(true);
    } catch {
      toast.error("Kopieren nicht möglich. Markiere die Adresse und kopiere sie von Hand.");
    }
  }

  function revoke(id: string) {
    setError(null);
    startTransition(async () => {
      const res = await revokeShareLinkAction(id);
      if (!res.ok) {
        setError(res.message ?? "Widerrufen nicht möglich.");
        return;
      }
      setLinks((cur) => (cur ?? []).map((l) => (l.id === id ? { ...l, active: false, revoked: true } : l)));
      toast.success("Link widerrufen.");
    });
  }

  return (
    <section className="space-y-3 border-t pt-4" aria-labelledby={`secret-link-${target.id}`}>
      <h3 id={`secret-link-${target.id}`} className="flex items-center gap-1.5 text-sm font-medium">
        <LinkIcon className="size-4" aria-hidden /> Geheimer Link
      </h3>
      <p className="text-xs text-muted-foreground">
        Jeder mit dem Link kann {target.kind === "tour" ? "die Tour" : "die Liste"} ohne Konto lesen. Er kann jederzeit widerrufen werden.
      </p>

      <form onSubmit={create} className="space-y-3">
        <fieldset className="space-y-1">
          <legend className="sr-only">Was der Link zeigt</legend>
          {OPTIONS.map((o) => (
            <label key={o.key} className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={opts[o.key]}
                onChange={(e) => setOpts((cur) => ({ ...cur, [o.key]: e.target.checked }))}
                className="size-4 accent-[var(--primary)]"
              />
              {o.label}
            </label>
          ))}
        </fieldset>
        <div className="space-y-1.5">
          <Label htmlFor={`link-expiry-${target.id}`}>Gültig bis (optional)</Label>
          <DateInputDE id={`link-expiry-${target.id}`} name="expiresOn" value={expiresOn} onChange={setExpiresOn} className="max-w-40" />
        </div>
        <Button type="submit" variant="outline" disabled={pending}>
          Link erstellen
        </Button>
      </form>

      {created && (
        <div role="status" className="space-y-2 rounded-lg border border-primary/40 bg-accent/40 p-3" data-testid="created-link">
          <p className="text-sm font-medium">Dein neuer Link</p>
          <div className="flex gap-2">
            <Input readOnly value={created} aria-label="Link-Adresse" onFocus={(e) => e.currentTarget.select()} data-testid="created-link-url" />
            <Button type="button" variant="outline" onClick={() => void copy()}>
              {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />} {copied ? "Kopiert" : "Kopieren"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Die Adresse wird nur jetzt angezeigt. Später ist sie nicht mehr abrufbar; dann hilft nur ein neuer Link.</p>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {links && links.length > 0 && (
        <ul className="divide-y rounded-lg border" aria-label="Bestehende Links">
          {links.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-sm" data-testid="dialog-link-row">
              <div className="min-w-0">
                <p className="font-medium">{statusOf(l)}</p>
                <p className="text-xs text-muted-foreground">{describe(l)}</p>
              </div>
              {l.active && (
                <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => revoke(l.id)}>
                  Widerrufen
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {links && links.length === 0 && <p className="text-xs text-muted-foreground">Noch kein Link erstellt.</p>}
    </section>
  );
}
