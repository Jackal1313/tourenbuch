"use client";

import { useEffect } from "react";
import { bindCacheToUser, clearPrivateCaches } from "@/lib/offline-cache";

/** Registriert den Service Worker (nur Produktion) und koppelt den Offline-Cache an den Nutzer. */
export function SwRegister({ userId }: { userId: string }) {
  useEffect(() => {
    void bindCacheToUser(userId);
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
    }
  }, [userId]);
  return null;
}

/** Auf Anmelde-Seiten: niemand ist angemeldet, also keine privaten Seiten im Cache behalten. */
export function ClearOfflineCaches() {
  useEffect(() => {
    void clearPrivateCaches();
  }, []);
  return null;
}
