"use client";

import { MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

/** Hell/Dunkel umschalten (Klasse `.dark` auf <html>, gespeichert von next-themes). */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Zwischen hellem und dunklem Design wechseln" // fester Name: ein themenabhaengiger Name erzeugt beim Hydrieren einen Mismatch
      title="Zwischen hellem und dunklem Design wechseln"
      onClick={() => setTheme(isDark ? "light" : "dark")}
    >
      <SunIcon className="hidden dark:block" />
      <MoonIcon className="dark:hidden" />
    </Button>
  );
}
