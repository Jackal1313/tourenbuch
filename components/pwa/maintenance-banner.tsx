"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2Icon, WifiOffIcon, WrenchIcon } from "lucide-react";
import { enableReadonly } from "@/lib/readonly-guard";

const CHECK_MS = 30_000;
type Status = "ok" | "maintenance" | "offline" | "back";

async function probe(): Promise<"ok" | "maintenance" | "offline"> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    // Body lesen: sonst bleibt die Anfrage fuer den Browser "offen" (blockiert z. B. Playwright-networkidle)
    await res.text().catch(() => {});
    return res.ok ? "ok" : "maintenance";
  } catch {
    // Server nicht erreichbar, obwohl der Browser online ist: ebenfalls Wartung/Ausfall
    return "maintenance";
  }
}

/**
 * Hinweisleiste, wenn Server oder Datenbank nicht erreichbar sind (oder das Geraet offline ist).
 * Die Seite stammt dann ggf. aus dem Service-Worker-Cache und ist veraltet; Aenderungen gehen nicht.
 * Fragt `/api/health` ab (alle 30 s, nur bei sichtbarem Tab) und bietet nach der Rueckkehr
 * "Aktualisieren" an (kein Auto-Reload, damit nichts Eingetipptes verloren geht).
 */
export function MaintenanceBanner() {
  const [status, setStatus] = useState<Status>("ok");
  const wasDown = useRef(false);

  useEffect(() => {
    let stopped = false;
    const run = async () => {
      if (document.visibilityState === "hidden") return;
      const next = await probe();
      if (stopped) return;
      if (next === "ok") {
        setStatus(wasDown.current ? "back" : "ok");
      } else {
        wasDown.current = true;
        setStatus(next);
      }
    };
    void run();
    const timer = setInterval(run, CHECK_MS);
    const trigger = () => void run();
    window.addEventListener("online", trigger);
    window.addEventListener("offline", trigger);
    document.addEventListener("visibilitychange", trigger);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("online", trigger);
      window.removeEventListener("offline", trigger);
      document.removeEventListener("visibilitychange", trigger);
    };
  }, []);

  // Nur lesen, solange Wartung/Offline: Formulare, Speichern und Uploads sind gesperrt
  const readonly = status === "maintenance" || status === "offline";
  useEffect(() => {
    if (!readonly) return;
    return enableReadonly(
      status === "offline"
        ? "Du bist offline – Änderungen sind gerade nicht möglich."
        : "Wegen Wartungsarbeiten sind Änderungen gerade nicht möglich.",
    );
  }, [readonly, status]);

  if (status === "ok") return null;

  const back = status === "back";
  const Icon = back ? CheckCircle2Icon : status === "offline" ? WifiOffIcon : WrenchIcon;
  const text = back
    ? "Das Tourenbuch ist wieder erreichbar."
    : status === "offline"
      ? "Du bist offline. Du siehst die zuletzt geladene Fassung, Änderungen sind gerade nicht möglich."
      : "Wartungsarbeiten: Du siehst die zuletzt geladene Fassung, Änderungen sind gerade nicht möglich. Du bleibst angemeldet.";

  return (
    <div
      role="status"
      className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-center text-sm ${
        back ? "bg-primary text-primary-foreground" : "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100"
      }`}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      <span>{text}</span>
      {back && (
        <button type="button" onClick={() => window.location.reload()} className="font-medium underline underline-offset-2">
          Aktualisieren
        </button>
      )}
    </div>
  );
}
