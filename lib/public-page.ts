/** Token-Aufloesung fuer die oeffentlichen Seiten (`/s/*`): Fehlversuch zaehlen, sonst Link. */
import "server-only";
import { notFound } from "next/navigation";
import { recordFailedToken } from "./public-link-guard";
import { clientIp } from "./rate-limit";
import { resolveLink, type ResolvedShareLink } from "./share-links";

/** Link zum Token oder einheitliches 404 (unbekannt, abgelaufen, widerrufen, kaputt). */
export async function requireLink(token: string): Promise<ResolvedShareLink> {
  const link = await resolveLink(token);
  if (!link) {
    await recordFailedToken(await clientIp()).catch(() => {});
    notFound();
  }
  return link;
}
