import type { Metadata } from "next";
import { Logo } from "@/components/app-shell/logo";
import { ThemeToggle } from "@/components/theme-toggle";

/** Oeffentliches Layout der Freigabe-Links: kein Login, keine App-Navigation, nicht indexierbar. */
export const metadata: Metadata = {
  title: "Geteilt mit dir",
  robots: { index: false, follow: false, noarchive: true, nocache: true },
  referrer: "no-referrer",
};

export default function PublicShareLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b bg-card/60">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Logo href={null} />
            <span className="text-sm text-muted-foreground">Geteilt mit dir</span>
          </div>
          <ThemeToggle />
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</main>
      <footer className="mx-auto w-full max-w-5xl px-4 pb-6 text-xs text-muted-foreground">
        Dieser Link ist geheim und nur lesend. Bitte nicht öffentlich weitergeben.
      </footer>
    </div>
  );
}
