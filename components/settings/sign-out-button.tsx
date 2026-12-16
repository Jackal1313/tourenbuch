"use client";

import { LogOutIcon } from "lucide-react";
import { signOutAction } from "@/app/(app)/actions";
import { SubmitButton } from "@/components/submit-button";
import { clearPrivateCaches } from "@/lib/offline-cache";

export function SignOutButton() {
  return (
    <form action={signOutAction} onSubmit={() => void clearPrivateCaches()}>
      <SubmitButton variant="outline">
        <LogOutIcon aria-hidden /> Abmelden
      </SubmitButton>
    </form>
  );
}
