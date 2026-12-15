import { requireAdmin } from "@/lib/session";

/** Alle /admin-Seiten nur fuer Admins (sonst 404). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return children;
}
