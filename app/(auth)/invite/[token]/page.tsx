import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { findOpenInviteByToken } from "@/lib/db/repos/invites";
import { acceptInviteAction } from "../../actions";

export const metadata: Metadata = { title: "Einladung" };

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const invite = await findOpenInviteByToken(token);

  if (!invite) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Einladung ungültig</CardTitle>
          <CardDescription>
            Diese Einladung ist abgelaufen, wurde widerrufen oder bereits verwendet. Bitte frage nach einer neuen
            Einladung.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          <Link href="/login" className="text-primary underline-offset-4 hover:underline">
            Zur Anmeldung
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Willkommen beim Tourenbuch</CardTitle>
        <CardDescription>
          Du wurdest mit <strong className="text-foreground">{invite.email}</strong> eingeladen. Wir schicken dir einen
          Anmeldelink an diese Adresse; beim ersten Anmelden wird dein Konto angelegt.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={acceptInviteAction}>
          <input type="hidden" name="token" value={token} />
          <Button type="submit" className="w-full">
            Einladung annehmen
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
