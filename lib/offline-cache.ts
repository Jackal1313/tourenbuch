"use client";
/** Hilfen fuer den Service Worker (`public/sw.js`): Registrierung und Leeren privater Caches. */

const PAGES_PREFIX = "tb-pages-";
const USER_KEY = "tb-offline-user";

/** Leert den Seiten-Cache (enthaelt private Tourdaten); Kartenkacheln und statische Assets bleiben. */
export async function clearPrivateCaches(): Promise<void> {
  try {
    if (typeof caches !== "undefined") {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith(PAGES_PREFIX)).map((k) => caches.delete(k)));
    }
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      reg?.active?.postMessage({ type: "clear-private-caches" });
    }
    localStorage.removeItem(USER_KEY);
  } catch {
    // Cache-Zugriff ist optional
  }
}

/** Merkt den angemeldeten Nutzer; bei Wechsel wird der Seiten-Cache vorher geleert. */
export async function bindCacheToUser(userId: string): Promise<void> {
  try {
    const prev = localStorage.getItem(USER_KEY);
    if (prev && prev !== userId) await clearPrivateCaches();
    localStorage.setItem(USER_KEY, userId);
  } catch {
    // localStorage nicht verfuegbar
  }
}
