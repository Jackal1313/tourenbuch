import { CheckIcon, CircleHelpIcon, HourglassIcon, UserMinusIcon, XIcon } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { inviteParticipantAction, removeParticipantAction, respondAction } from "@/app/(app)/tours/planning-actions";
import type { ParticipantView } from "@/lib/db/repos/participants";
import { PARTICIPANT_STATUS_LABELS } from "@/lib/labels";
import type { ParticipantStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const ICONS: Record<ParticipantStatus, typeof CheckIcon> = { accepted: CheckIcon, maybe: CircleHelpIcon, declined: XIcon, invited: HourglassIcon };
const TONES: Record<ParticipantStatus, string> = {
  accepted: "text-status-done",
  maybe: "text-glacier",
  declined: "text-muted-foreground",
  invited: "text-alpenglow",
};

/** Teilnehmer mit Zu-/Absage. Besitzer laedt ein/entfernt; Eingeladene antworten fuer sich selbst. */
export function ParticipantsCard({
  tourId,
  ownerName,
  participants,
  invitable,
  isOwner,
  currentUserId,
}: {
  tourId: string;
  ownerName: string;
  participants: ParticipantView[];
  invitable: { id: string; name: string }[];
  isOwner: boolean;
  currentUserId: string;
}) {
  const mine = participants.find((p) => p.userId === currentUserId);
  const counts = participants.reduce<Record<ParticipantStatus, number>>(
    (acc, p) => ({ ...acc, [p.status]: acc[p.status] + 1 }),
    { invited: 0, accepted: 0, maybe: 0, declined: 0 },
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Teilnehmer</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {mine && (
          <div className="rounded-lg border border-alpenglow/40 bg-alpenglow/5 p-3">
            <p className="text-sm font-medium">
              Du bist eingeladen: <span className={cn("font-semibold", TONES[mine.status])}>{PARTICIPANT_STATUS_LABELS[mine.status]}</span>
            </p>
            <form action={respondAction} className="mt-2 flex flex-wrap gap-2">
              <input type="hidden" name="tourId" value={tourId} />
              <Button type="submit" name="status" value="accepted" variant={mine.status === "accepted" ? "default" : "outline"}>
                <CheckIcon aria-hidden /> Zusagen
              </Button>
              <Button type="submit" name="status" value="maybe" variant={mine.status === "maybe" ? "default" : "outline"}>
                <CircleHelpIcon aria-hidden /> Vielleicht
              </Button>
              <Button type="submit" name="status" value="declined" variant={mine.status === "declined" ? "default" : "outline"}>
                <XIcon aria-hidden /> Absagen
              </Button>
            </form>
          </div>
        )}

        <ul className="divide-y rounded-lg border">
          <li className="flex min-h-11 items-center justify-between gap-3 px-3 py-1.5">
            <span className="font-medium">{ownerName}</span>
            <span className="text-sm text-muted-foreground">Organisator</span>
          </li>
          {participants.map((p) => {
            const Icon = ICONS[p.status];
            return (
              <li key={p.userId} className="flex min-h-11 items-center justify-between gap-3 px-3 py-1.5">
                <span className="font-medium">
                  {p.name}
                  {p.userId === currentUserId && <span className="ml-1.5 text-xs text-muted-foreground">(du)</span>}
                </span>
                <span className="flex items-center gap-2">
                  <span className={cn("inline-flex items-center gap-1 text-sm", TONES[p.status])}>
                    <Icon className="size-4" aria-hidden /> {PARTICIPANT_STATUS_LABELS[p.status]}
                  </span>
                  {isOwner && (
                    <form action={removeParticipantAction}>
                      <input type="hidden" name="tourId" value={tourId} />
                      <input type="hidden" name="userId" value={p.userId} />
                      <Button type="submit" variant="ghost" size="icon-sm" aria-label={`${p.name} entfernen`} title="Entfernen">
                        <UserMinusIcon aria-hidden />
                      </Button>
                    </form>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        {participants.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {counts.accepted} zugesagt · {counts.maybe} vielleicht · {counts.invited} offen · {counts.declined} abgesagt
          </p>
        )}

        {isOwner &&
          (invitable.length > 0 ? (
            <ActionForm action={inviteParticipantAction} className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <input type="hidden" name="tourId" value={tourId} />
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="invite-user">Person einladen</Label>
                <NativeSelect id="invite-user" name="userId" defaultValue="" required>
                  <option value="" disabled>
                    Bitte wählen …
                  </option>
                  {invitable.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <SubmitButton variant="outline">
                Einladen
              </SubmitButton>
            </ActionForm>
          ) : (
            <p className="text-sm text-muted-foreground">Alle Nutzer sind bereits eingeladen.</p>
          ))}
        {isOwner && <p className="text-xs text-muted-foreground">Eingeladene sehen die Tour auch, wenn sie privat ist.</p>}
      </CardContent>
    </Card>
  );
}
