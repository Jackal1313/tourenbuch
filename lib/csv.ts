/**
 * CSV-Bau fuer den Excel-DE-Export: UTF-8 mit BOM, Trennzeichen `;`, CRLF,
 * Felder mit `;`, `"` oder Zeilenumbruch in Anfuehrungszeichen (verdoppelt). Rein, getestet.
 */
export const CSV_BOM = "﻿";
export const CSV_SEPARATOR = ";";

export type CsvCell = string | number | null | undefined;

export interface CsvOptions {
  /** Dezimalkomma statt Punkt bei Zahlen (Excel DE). */
  decimalComma?: boolean;
  /** BOM voranstellen (Standard: ja). */
  bom?: boolean;
}

/**
 * Schutz vor Formel-Injection in Excel: Textfelder, die mit `=`, `+`, `-`, `@` beginnen,
 * bekommen ein `'` vorangestellt. Zahlen (Typ number) bleiben unberuehrt.
 */
function neutralizeFormula(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export function formatCsvCell(value: CsvCell, opts: CsvOptions = {}): string {
  if (value == null) return "";
  let text: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    text = String(value);
    if (opts.decimalComma) text = text.replace(".", ",");
  } else {
    text = neutralizeFormula(value);
  }
  if (/[;"\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function buildCsv(header: readonly string[], rows: readonly (readonly CsvCell[])[], opts: CsvOptions = {}): string {
  const lines = [header.map((h) => formatCsvCell(h)).join(CSV_SEPARATOR)];
  for (const row of rows) lines.push(row.map((c) => formatCsvCell(c, opts)).join(CSV_SEPARATOR));
  return (opts.bom === false ? "" : CSV_BOM) + lines.join("\r\n") + "\r\n";
}
