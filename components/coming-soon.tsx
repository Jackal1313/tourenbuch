import { ConstructionIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Platzhalter fuer noch nicht umgesetzte Bereiche. */
export function ComingSoon({ title, description }: { title: string; description?: string }) {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold">{title}</h1>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ConstructionIcon className="size-5 text-alpenglow" aria-hidden /> Kommt bald
          </CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Dieser Bereich ist noch in Arbeit.
        </CardContent>
      </Card>
    </div>
  );
}
