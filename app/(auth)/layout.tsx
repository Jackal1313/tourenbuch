import { MountainSnowIcon } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";

/** Oeffentliches Layout fuer Login und Einladung. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col">
      <div className="flex justify-end p-3">
        <ThemeToggle />
      </div>
      <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 pb-16">
        <div className="flex items-center gap-2 font-heading text-3xl font-semibold text-primary">
          <MountainSnowIcon className="size-8" aria-hidden />
          Tourenbuch
        </div>
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
