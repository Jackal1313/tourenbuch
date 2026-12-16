"use client";

import { DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

/** Dropdown "Exportieren": CSV, CSV mit Dezimalkomma, GPX-ZIP (jeweils fuer die aktuelle Auswahl). */
export function ExportMenu({ query }: { query: string }) {
  const q = (extra?: string) => {
    const p = new URLSearchParams(query);
    if (extra) p.set("decimal", extra);
    return p.size ? `?${p}` : "";
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <DownloadIcon aria-hidden /> Exportieren
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuItem asChild>
          <a href={`/api/export/tours.csv${q()}`} download>
            CSV
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={`/api/export/tours.csv${q("comma")}`} download title="Zahlen mit Dezimalkomma (Excel DE)">
            CSV mit Dezimalkomma
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={`/api/export/gpx.zip${q()}`} download title="Alle angezeigten Touren mit Track als ZIP (höchstens 150)">
            GPX (ZIP)
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
