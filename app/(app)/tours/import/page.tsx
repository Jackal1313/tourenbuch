import { redirect } from "next/navigation";

/** Alter Einstieg: der Import lebt jetzt unter `/tours/add`. */
export default function ImportPage() {
  redirect("/tours/add");
}
