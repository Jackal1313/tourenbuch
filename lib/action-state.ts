/** Rueckgabe von Server Actions fuer Formulare mit Rueckmeldung (`useActionState`). */
export type ActionState = { status: "idle" } | { status: "ok"; message: string } | { status: "error"; message: string };

export const IDLE: ActionState = { status: "idle" };
export const ok = (message: string): ActionState => ({ status: "ok", message });
export const fail = (message: string): ActionState => ({ status: "error", message });
