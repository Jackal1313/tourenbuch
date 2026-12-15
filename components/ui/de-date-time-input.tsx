"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { INVALID_DATE_MESSAGE, INVALID_TIME_MESSAGE, isoToDE, parseDateDE, parseTimeDE, RAW_SUFFIX } from "@/lib/de-date-input";

export { parseDateDE, parseTimeDE } from "@/lib/de-date-input";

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

/** Erstes ungueltiges DE-Datums-/Zeitfeld eines Formulars (fuer Formulare mit `noValidate`). */
export function firstInvalidDeInput(form: HTMLFormElement): HTMLInputElement | null {
  return form.querySelector<HTMLInputElement>("input[data-de-invalid]");
}

/**
 * Submit-Schutz: ungueltiger Text setzt eine Constraint-Validity, damit der Browser das Formular
 * nicht abschickt (statt still ein leeres Datum zu senden).
 */
function useValidity(invalid: boolean, message: string) {
  const ref = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    ref.current?.setCustomValidity(invalid ? message : "");
  }, [invalid, message]);
  return ref;
}

export function DateInputDE({ name, value, defaultValue, onChange, ...rest }: Props) {
  const { text, setText, iso, invalid } = useDeInput(parseDateDE, isoToDE, { name, value, defaultValue });
  const ref = useValidity(invalid, INVALID_DATE_MESSAGE);
  return (
    <>
      <Input
        {...rest}
        ref={ref}
        data-de-invalid={invalid || undefined}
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
      <input type="hidden" name={`${name}${RAW_SUFFIX}`} value={text} />
    </>
  );
}

export function TimeInputDE({ name, value, defaultValue, onChange, ...rest }: Props) {
  const { text, setText, iso, invalid } = useDeInput(parseTimeDE, (s) => s, { name, value, defaultValue });
  const ref = useValidity(invalid, INVALID_TIME_MESSAGE);
  return (
    <>
      <Input
        {...rest}
        ref={ref}
        data-de-invalid={invalid || undefined}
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
      <input type="hidden" name={`${name}${RAW_SUFFIX}`} value={text} />
    </>
  );
}
