import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Anmeldung fehlgeschlagen" };

const MESSAGES: Record<string, string> = {
  Verification: "Der Anmeldelink ist abgelaufen oder wurde bereits verwendet. Fordere einfach einen neuen an.",
  AccessDenied: "Für diese E-Mail-Adresse ist keine Anmeldung möglich. Das Tourenbuch ist nur auf Einladung nutzbar.",
  Configuration: "Die Anmeldung ist gerade nicht möglich (Serverkonfiguration).",
};

export default async function LoginErrorPage({ searchParams }: PageProps<"/login/error">) {
  const { error } = await searchParams;
  const key = typeof error === "string" ? error : "";
  const message = MESSAGES[key] ?? "Bei der Anmeldung ist ein Fehler aufgetreten.";
  return (
    <Card>
      <CardHeader>
        <CardTitle>Anmeldung fehlgeschlagen</CardTitle>
        <CardDescription>{message}</CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        <Link href="/login" className="text-primary underline-offset-4 hover:underline">
          Zurück zur Anmeldung
        </Link>
      </CardContent>
    </Card>
  );
}
