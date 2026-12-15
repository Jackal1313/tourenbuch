import { expect } from "@playwright/test";
import { MAILPIT_API } from "../env";

interface MailSummary {
  ID: string;
  Subject: string;
  To: { Address: string }[];
  Created: string;
}

export async function clearMailbox(): Promise<void> {
  const res = await fetch(`${MAILPIT_API}/messages`, { method: "DELETE" });
  if (!res.ok) throw new Error(`Mailpit nicht erreichbar (${res.status}). Laeuft "npm run docker:up"?`);
}

/** Alle Mails an eine Adresse (neueste zuerst). */
export async function mailsTo(address: string): Promise<MailSummary[]> {
  const res = await fetch(`${MAILPIT_API}/search?query=${encodeURIComponent(`to:${address}`)}`);
  expect(res.ok, "Mailpit-Suche").toBe(true);
  const json = (await res.json()) as { messages: MailSummary[] };
  return json.messages ?? [];
}

/** Wartet auf eine neue Mail an `address` (Betreff enthaelt `subject`) und liefert den ersten Link, der `linkPart` enthaelt. */
export async function waitForMailLink(address: string, opts: { subject: string; linkPart: string; knownIds?: Set<string> }): Promise<string> {
  const known = opts.knownIds ?? new Set<string>();
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const hit = (await mailsTo(address)).find((m) => m.Subject.includes(opts.subject) && !known.has(m.ID));
        if (!hit) return undefined;
        const res = await fetch(`${MAILPIT_API}/message/${hit.ID}`);
        const msg = (await res.json()) as { Text: string };
        link = msg.Text.match(/https?:\/\/\S+/g)?.find((u) => u.includes(opts.linkPart));
        return link;
      },
      { message: `Mail "${opts.subject}" an ${address}`, timeout: 20_000, intervals: [250, 500, 1000] },
    )
    .toBeTruthy();
  return link!;
}

export async function mailIds(address: string): Promise<Set<string>> {
  return new Set((await mailsTo(address)).map((m) => m.ID));
}
