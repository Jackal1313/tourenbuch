"use client";

import { UrlImport } from "./url-import";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** Einstieg fuer Importe: Datei (Tourformular mit Upload) und URL . */
export function ImportTabs({ fileForm, groups = [] }: { fileForm: React.ReactNode; groups?: { id: string; name: string }[] }) {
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
        <UrlImport groups={groups} />
      </TabsContent>
    </Tabs>
  );
}
