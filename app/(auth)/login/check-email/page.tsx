import type { Metadata } from "next";
import Link from "next/link";
import { MailCheckIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "E-Mail prüfen" };

export default function CheckEmailPage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MailCheckIcon className="size-5 text-primary" aria-hidden /> Schau in dein Postfach
        </CardTitle>
        <CardDescription>
          Wenn für diese Adresse ein Konto oder eine Einladung besteht, haben wir dir einen Anmeldelink geschickt. Der
          Link ist eine Stunde gültig.
        </CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        <Link href="/login" className="text-primary underline-offset-4 hover:underline">
          Zurück zur Anmeldung
        </Link>
      </CardContent>
    </Card>
  );
}
