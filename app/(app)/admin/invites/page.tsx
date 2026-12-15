import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listOpenInvites } from "@/lib/db/repos/invites";
import { INVITE_TTL_DAYS } from "@/lib/invite-token";
import { requireAdmin } from "@/lib/session";
import { revokeInviteAction } from "./actions";
import { InviteForm } from "./invite-form";

export const metadata: Metadata = { title: "Einladungen" };

const fmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

export default async function InvitesPage() {
  // Nicht nur im Layout pruefen: Layouts werden bei Client-Navigation nicht neu gerendert.
  await requireAdmin();
  const invites = await listOpenInvites();
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold">Einladungen</h1>
      <Card>
        <CardHeader>
          <CardTitle>Neue Einladung</CardTitle>
          <CardDescription>
            Die Person erhält eine E-Mail mit einem Link, der {INVITE_TTL_DAYS} Tage gültig ist. Nur eingeladene
            Adressen können sich anmelden.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <InviteForm />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Offene Einladungen</CardTitle>
        </CardHeader>
        <CardContent>
          {invites.length === 0 ? (
            <p className="text-sm text-muted-foreground">Keine offenen Einladungen.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>E-Mail</TableHead>
                  <TableHead className="hidden sm:table-cell">Eingeladen</TableHead>
                  <TableHead>Gültig bis</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {invites.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell className="font-medium">{inv.email}</TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      {fmt.format(inv.createdAt)}
                      {inv.invitedByEmail ? ` · ${inv.invitedByEmail}` : ""}
                    </TableCell>
                    <TableCell className="tabular-nums">{fmt.format(inv.expiresAt)}</TableCell>
                    <TableCell>
                      <form action={revokeInviteAction}>
                        <input type="hidden" name="id" value={inv.id} />
                        <Button type="submit" variant="destructive" size="sm">
                          Widerrufen
                        </Button>
                      </form>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
