"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface AutocompleteProps<T> {
  value: string;
  onValueChange: (text: string) => void;
  /** Vorschlaege zum Suchtext (wird entprellt aufgerufen). */
  fetchItems: (query: string, signal: AbortSignal) => Promise<T[]>;
  itemKey: (item: T) => string;
  renderItem: (item: T) => React.ReactNode;
  onSelect: (item: T) => void;
  /** Zusaetzlicher letzter Eintrag, z. B. "Neu anlegen"; wird nur bei nicht-leerem Text gezeigt. */
  createLabel?: (text: string) => string;
  onCreate?: (text: string) => void;
  /** Ab so vielen Zeichen wird gesucht. */
  minChars?: number;
  placeholder?: string;
  id?: string;
  ariaLabel?: string;
  invalid?: boolean;
  className?: string;
}

/** Einfaches Combobox-Feld mit Tastatursteuerung (Pfeile, Enter, Escape). */
export function Autocomplete<T>({
  value,
  onValueChange,
  fetchItems,
  itemKey,
  renderItem,
  onSelect,
  createLabel,
  onCreate,
  minChars = 2,
  placeholder,
  id,
  ariaLabel,
  invalid,
  className,
}: AutocompleteProps<T>) {
  const listId = useId();
  const [fetched, setItems] = useState<T[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const skipNext = useRef(false);

  useEffect(() => {
    if (skipNext.current) {
      skipNext.current = false;
      return;
    }
    const q = value.trim();
    if (q.length < minChars) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetchItems(q, ctrl.signal);
        setItems(res);
        setActive(-1);
      } catch {
        if (!ctrl.signal.aborted) setItems([]);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
    // fetchItems absichtlich nicht in den Deps: Aufrufer erzeugen sie bei jedem Render neu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, minChars]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const items = value.trim().length >= minChars ? fetched : [];
  const showCreate = Boolean(createLabel && onCreate && value.trim().length >= 1);
  const total = items.length + (showCreate ? 1 : 0);

  function choose(i: number) {
    if (i < items.length) {
      skipNext.current = true;
      onSelect(items[i]!);
    } else if (showCreate) {
      onCreate!(value.trim());
    }
    setOpen(false);
  }

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        role="combobox"
        aria-expanded={open && total > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        onChange={(e) => {
          onValueChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(total - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(-1, a - 1));
          } else if (e.key === "Enter" && open && active >= 0) {
            e.preventDefault();
            choose(active);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {open && (total > 0 || loading) && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full min-w-56 overflow-auto rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-lg"
        >
          {items.map((item, i) => (
            <li
              key={itemKey(item)}
              role="option"
              aria-selected={active === i}
              className={cn("cursor-pointer rounded-md px-2 py-1.5", active === i ? "bg-accent text-accent-foreground" : "hover:bg-muted")}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(i);
              }}
            >
              {renderItem(item)}
            </li>
          ))}
          {showCreate && (
            <li
              role="option"
              aria-selected={active === items.length}
              className={cn(
                "cursor-pointer rounded-md px-2 py-1.5 text-alpenglow",
                active === items.length ? "bg-accent" : "hover:bg-muted",
              )}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(items.length);
              }}
            >
              {createLabel!(value.trim())}
            </li>
          )}
          {loading && items.length === 0 && <li className="px-2 py-1.5 text-muted-foreground">Suche …</li>}
        </ul>
      )}
    </div>
  );
}
