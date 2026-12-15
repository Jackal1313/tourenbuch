"use client";

import { useActionState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { IDLE, type ActionState } from "@/lib/action-state";

/**
 * Formular mit Server Action, die einen `ActionState` liefert: Rueckmeldung als Toast
 * (Erfolg/Fehler), bei Erfolg wird das Formular geleert.
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = true,
  onSuccess,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  children: React.ReactNode | ((pending: boolean) => React.ReactNode);
  className?: string;
  resetOnSuccess?: boolean;
  /** Nach erfolgreicher Aktion, z. B. um lokalen State zurueckzusetzen. */
  onSuccess?: () => void;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, IDLE);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === "ok") {
      toast.success(state.message);
      if (resetOnSuccess) ref.current?.reset();
      onSuccess?.();
    } else if (state.status === "error") {
      toast.error(state.message);
    }
    // onSuccess bewusst nicht in den Deps (Aufrufer erzeugen sie bei jedem Render neu)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, resetOnSuccess]);
  return (
    <form ref={ref} action={formAction} className={className}>
      {typeof children === "function" ? children(pending) : children}
      {state.status === "error" && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {state.message}
        </p>
      )}
    </form>
  );
}
