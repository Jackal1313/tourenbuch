import { MaintenanceBoundary } from "@/components/pwa/maintenance-boundary";
import { ClearOfflineCaches } from "@/components/pwa/sw-register";
import { Logo } from "@/components/app-shell/logo";
import { ThemeToggle } from "@/components/theme-toggle";

/** Oeffentliches Layout fuer Login und Einladung. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col">
      <ClearOfflineCaches />
      <div className="flex justify-end p-3">
        <ThemeToggle />
      </div>
      <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 pb-16">
        <Logo href={null} size="lg" />
        <div className="w-full max-w-sm">
          <MaintenanceBoundary>{children}</MaintenanceBoundary>
        </div>
      </main>
    </div>
  );
}
