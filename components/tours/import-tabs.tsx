"use client";

import { ConstructionIcon } from "lucide-react";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** Einstieg fuer Importe: Datei (Tourformular mit Upload) und URL (Platzhalter). */
export function ImportTabs({ fileForm }: { fileForm: React.ReactNode }) {
  return (
    <Tabs defaultValue="file">
      <TabsList>
        <TabsTrigger value="file">Datei</TabsTrigger>
        <TabsTrigger value="url">URL</TabsTrigger>
      </TabsList>
      <TabsContent value="file" className="space-y-3">
        <p className="text-sm text-muted-foreground">
          GPX- oder FIT-Datei (bis 15 MB) wählen: Strecke, Höhenmeter, Dauer und Gipfelvorschläge werden vorausgefüllt, bevor du speicherst.
        </p>
        {fileForm}
      </TabsContent>
      <TabsContent value="url">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ConstructionIcon className="size-5 text-alpenglow" aria-hidden /> Kommt bald
            </CardTitle>
            <CardDescription>Der Import per Link (alpenvereinaktiv, Outdooractive, komoot u. a.) ist noch in Arbeit.</CardDescription>
          </CardHeader>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
