/**
 * Alle Job-Handler registrieren. Neues Feature mit Jobs:
 *   1. Payload-Typ in `JobPayloads` ergaenzen (Declaration Merging, siehe ../types.ts)
 *   2. Handler-Modul mit `registerJobHandler(...)` anlegen
 *   3. hier importieren
 */
import "./system";
import "./weather";
import "./strava";
import "./track-huts";
