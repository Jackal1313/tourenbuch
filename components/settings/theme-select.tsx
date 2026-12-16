"use client";

import { useSyncExternalStore } from "react";
import { MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";

const noopSubscribe = () => () => {};

/** Hell/Dunkel waehlen (nach dem Hydrieren markiert, um Mismatches zu vermeiden). */
export function ThemeSelect() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const current = mounted ? resolvedTheme : null;
  return (
    <div role="group" aria-label="Darstellung" className="flex gap-2">
      <Button type="button" variant={current === "light" ? "default" : "outline"} aria-pressed={current === "light"} onClick={() => setTheme("light")}>
        <SunIcon aria-hidden /> Hell
      </Button>
      <Button type="button" variant={current === "dark" ? "default" : "outline"} aria-pressed={current === "dark"} onClick={() => setTheme("dark")}>
        <MoonIcon aria-hidden /> Dunkel
      </Button>
    </div>
  );
}
