import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isDbReachable, ServiceUnavailableError } from "@/lib/db-health";
import { getCurrentUser } from "@/lib/session";
import { requestLoginLinkAction } from "../actions";

export const metadata: Metadata = { title: "Anmelden" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getCurrentUser()) redirect("/tours");
  // Ohne DB funktioniert die Anmeldung nicht: Wartungsseite statt eines toten Formulars.
  if (!(await isDbReachable())) throw new ServiceUnavailableError();
  const { callbackUrl } = await searchParams;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Anmelden</CardTitle>
        <CardDescription>
          Wir schicken dir einen Anmeldelink per E-Mail. Das Tourenbuch ist nur auf Einladung nutzbar.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={requestLoginLinkAction} className="space-y-4">
          <input type="hidden" name="callbackUrl" value={typeof callbackUrl === "string" ? callbackUrl : "/tours"} />
          <div className="space-y-1.5">
            <Label htmlFor="email">E-Mail-Adresse</Label>
            <Input id="email" name="email" type="email" required autoComplete="email" placeholder="name@beispiel.de" />
          </div>
          <Button type="submit" className="w-full">
            Anmeldelink senden
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
