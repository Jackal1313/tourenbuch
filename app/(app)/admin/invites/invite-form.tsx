"use client";

import { useActionState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createInviteAction, type InviteFormState } from "./actions";

export function InviteForm() {
  const [state, formAction, pending] = useActionState<InviteFormState, FormData>(createInviteAction, { status: "idle" });
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.status === "ok") {
      toast.success(state.message);
      formRef.current?.reset();
    } else if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="flex-1 space-y-1.5">
        <Label htmlFor="invite-email">E-Mail-Adresse</Label>
        <Input id="invite-email" name="email" type="email" required placeholder="name@beispiel.de" autoComplete="off" />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Wird gesendet …" : "Einladen"}
      </Button>
    </form>
  );
}
