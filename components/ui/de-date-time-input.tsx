"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { isIsoDate } from "@/lib/dates";

/** `01.07.2026` / `1.7.26` -> `2026-07-01`; leer oder ungueltig -> null. */
export function parseDateDE(text: string): string | null {
  const m = /^\s*(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})\s*$/.exec(text);
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const iso = `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

function isoToDE(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

/** `8:30`, `08.30`, `0830` -> `08:30`; sonst null. */
export function parseTimeDE(text: string): string | null {
  const m = /^\s*(\d{1,2})[:.]?(\d{2})\s*$/.exec(text);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

type Props = Omit<React.ComponentProps<typeof Input>, "type" | "value" | "defaultValue" | "onChange" | "name"> & {
  name: string;
  /** ISO (YYYY-MM-DD bzw. HH:MM), kontrolliert oder Startwert. */
  value?: string;
  defaultValue?: string;
  onChange?: (iso: string) => void;
};

function useDeInput(parse: (t: string) => string | null, toText: (iso: string) => string, props: Props) {
  const [text, setText] = React.useState(toText(props.value ?? props.defaultValue ?? ""));
  // Kontrolliert: externer Wert (z. B. nach Import) uebernehmen, sobald er vom Text abweicht.
  const [lastValue, setLastValue] = React.useState(props.value);
  if (props.value !== lastValue) {
    setLastValue(props.value);
    if (props.value !== undefined && (parse(text) ?? "") !== props.value) setText(toText(props.value));
  }
  const iso = parse(text) ?? "";
  const invalid = text.trim() !== "" && !iso;
  return { text, setText, iso, invalid };
}

export function DateInputDE({ name, value, defaultValue, onChange, ...rest }: Props) {
  const { text, setText, iso, invalid } = useDeInput(parseDateDE, isoToDE, { name, value, defaultValue });
  return (
    <>
      <Input
        {...rest}
        type="text"
        inputMode="numeric"
        placeholder="TT.MM.JJJJ"
        autoComplete="off"
        value={text}
        aria-invalid={invalid || rest["aria-invalid"] || undefined}
        onChange={(e) => {
          setText(e.target.value);
          onChange?.(parseDateDE(e.target.value) ?? "");
        }}
      />
      <input type="hidden" name={name} value={iso} />
    </>
  );
}

export function TimeInputDE({ name, value, defaultValue, onChange, ...rest }: Props) {
  const { text, setText, iso, invalid } = useDeInput(parseTimeDE, (s) => s, { name, value, defaultValue });
  return (
    <>
      <Input
        {...rest}
        type="text"
        inputMode="numeric"
        placeholder="HH:MM"
        autoComplete="off"
        value={text}
        aria-invalid={invalid || rest["aria-invalid"] || undefined}
        onChange={(e) => {
          setText(e.target.value);
          onChange?.(parseTimeDE(e.target.value) ?? "");
        }}
      />
      <input type="hidden" name={name} value={iso} />
    </>
  );
}
