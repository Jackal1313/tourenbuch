import type { Metadata } from "next";
import { LogOutIcon, Trash2Icon, UserMinusIcon, UsersIcon } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { ConfirmActionButton } from "@/components/confirm-action-button";
import { Badge } from "@/components/ui/badge";
import { SubmitButton } from "@/components/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { canLeaveGroup, canManageGroup } from "@/lib/authz";
import { listGroupsForUser } from "@/lib/db/repos/groups";
import { requireUser } from "@/lib/session";
import { addMemberAction, createGroupAction, deleteGroupAction, leaveGroupAction, removeMemberAction, renameGroupAction } from "./actions";

export const metadata: Metadata = { title: "Gruppen" };

export default async function GroupsPage() {
  const user = await requireUser();
  const groups = await listGroupsForUser(user.id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">Gruppen</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Mit Gruppen teilst du Touren: Beim Anlegen oder Bearbeiten einer Tour wählst du „Gruppen“ als Sichtbarkeit und die passenden Gruppen aus.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Neue Gruppe</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={createGroupAction} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="new-group-name">Name</Label>
              <Input id="new-group-name" name="name" required maxLength={80} placeholder="z. B. Bergfreunde" autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-group-desc">Beschreibung (optional)</Label>
              <Input id="new-group-desc" name="description" maxLength={300} autoComplete="off" />
            </div>
            <SubmitButton pendingLabel="Wird angelegt …">Anlegen</SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>

      {groups.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <UsersIcon className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium">Du bist noch in keiner Gruppe.</p>
          <p className="mt-1 text-sm text-muted-foreground">Lege oben eine Gruppe an und füge bestehende Nutzer per E-Mail hinzu.</p>
        </div>
      ) : (
        <ul className="space-y-4">
          {groups.map((g) => {
            const manage = canManageGroup(user, g.members);
            const leave = canLeaveGroup(user.id, g.members);
            return (
              <li key={g.id}>
                <Card>
                  <CardHeader>
                    <CardTitle className="flex flex-wrap items-center gap-2">
                      {g.name}
                      <Badge variant={manage ? "default" : "secondary"}>{manage ? "Besitzer" : "Mitglied"}</Badge>
                    </CardTitle>
                    {g.description && <CardDescription>{g.description}</CardDescription>}
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div>
                      <h3 className="mb-2 text-sm font-medium">Mitglieder ({g.members.length})</h3>
                      <ul className="divide-y rounded-lg border">
                        {g.members.map((m) => (
                          <li key={m.userId} className="flex min-h-11 items-center justify-between gap-3 px-3 py-1.5">
                            <div className="min-w-0">
                              <span className="font-medium">{m.name}</span>
                              {m.userId === user.id && <span className="ml-1.5 text-xs text-muted-foreground">(du)</span>}
                              {m.role === "owner" && <span className="ml-1.5 text-xs text-muted-foreground">· Besitzer</span>}
                              <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                            </div>
                            {manage && m.role !== "owner" && (
                              <ConfirmActionButton
                                action={removeMemberAction}
                                fields={{ groupId: g.id, userId: m.userId }}
                                label="Entfernen"
                                size="xs"
                                variant="ghost"
                                icon={<UserMinusIcon aria-hidden />}
                                title="Mitglied entfernen?"
                                description={`${m.name} sieht danach keine mit „${g.name}“ geteilten Touren mehr. Von ${m.name} in diese Gruppe geteilte Touren werden nicht mehr mit der Gruppe geteilt.`}
                                confirmLabel="Entfernen"
                              />
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {manage && (
                      <>
                        <ActionForm action={addMemberAction} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                          <input type="hidden" name="groupId" value={g.id} />
                          <div className="flex-1 space-y-1.5">
                            <Label htmlFor={`add-${g.id}`}>Mitglied hinzufügen (E-Mail eines bestehenden Nutzers)</Label>
                            <Input id={`add-${g.id}`} name="email" type="email" required placeholder="name@beispiel.de" autoComplete="off" />
                          </div>
                          <SubmitButton variant="outline">
                            Hinzufügen
                          </SubmitButton>
                        </ActionForm>

                        <ActionForm action={renameGroupAction} resetOnSuccess={false} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                          <input type="hidden" name="groupId" value={g.id} />
                          <div className="space-y-1.5">
                            <Label htmlFor={`name-${g.id}`}>Name</Label>
                            <Input id={`name-${g.id}`} name="name" defaultValue={g.name} required maxLength={80} />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`desc-${g.id}`}>Beschreibung</Label>
                            <Input id={`desc-${g.id}`} name="description" defaultValue={g.description ?? ""} maxLength={300} />
                          </div>
                          <SubmitButton variant="outline">
                            Speichern
                          </SubmitButton>
                        </ActionForm>

                        <div className="border-t pt-4">
                          <ConfirmActionButton
                            action={deleteGroupAction}
                            fields={{ groupId: g.id }}
                            label="Gruppe löschen"
                            icon={<Trash2Icon aria-hidden />}
                            title="Gruppe löschen?"
                            description={`„${g.name}“ wird gelöscht. Touren, die mit dieser Gruppe geteilt waren, sind für die Mitglieder danach nicht mehr sichtbar. Das kann nicht rückgängig gemacht werden.`}
                            confirmLabel="Endgültig löschen"
                          />
                        </div>
                      </>
                    )}

                    {leave && (
                      <div className="border-t pt-4">
                        <ConfirmActionButton
                          action={leaveGroupAction}
                          fields={{ groupId: g.id }}
                          label="Gruppe verlassen"
                          variant="outline"
                          icon={<LogOutIcon aria-hidden />}
                          title="Gruppe verlassen?"
                          description={`Du siehst danach keine mit „${g.name}“ geteilten Touren mehr. Deine eigenen Freigaben an diese Gruppe werden entfernt.`}
                          confirmLabel="Verlassen"
                        />
                      </div>
                    )}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
