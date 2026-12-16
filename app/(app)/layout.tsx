import { AppHeader } from "@/components/app-shell/app-header";
import { MobileNav } from "@/components/app-shell/mobile-nav";
import { MaintenanceBanner } from "@/components/pwa/maintenance-banner";
import { SwRegister } from "@/components/pwa/sw-register";
import { countPendingInbox } from "@/lib/db/repos/strava";
import { requireUser } from "@/lib/session";

/** Layout aller geschuetzten Seiten: prueft die Session gegen die DB und rendert die App-Shell. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const stravaPending = await countPendingInbox(user.id).catch(() => 0);
  return (
    <>
      <SwRegister userId={user.id} />
      <MaintenanceBanner />
      <AppHeader user={user} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-24 lg:pb-10">{children}</main>
      <MobileNav isAdmin={user.isAdmin} stravaPending={stravaPending} />
    </>
  );
}
