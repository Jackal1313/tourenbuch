import { describe, expect, it } from "vitest";
import {
  canEditCustomHut,
  canEditTour,
  canManageGroup,
  canReadTour,
  canRespondToParticipation,
  type TourAccessInfo,
} from "@/lib/authz";

const A = "user-a";
const B = "user-b";
const C = "user-c";

function tour(overrides: Partial<TourAccessInfo> = {}): TourAccessInfo {
  return { ownerId: B, visibility: "private", participantIds: [], sharedGroupIds: [], ...overrides };
}

describe("canReadTour", () => {
  it("Besitzer sieht eigene private Tour", () => {
    expect(canReadTour(B, tour())).toBe(true);
  });

  it("A sieht private Tour von B nicht", () => {
    expect(canReadTour(A, tour())).toBe(false);
  });

  it("nicht angemeldet sieht nichts, auch nicht all_users", () => {
    expect(canReadTour(null, tour({ visibility: "all_users" }))).toBe(false);
    expect(canReadTour(undefined, tour({ visibility: "all_users" }))).toBe(false);
  });

  it("Teilnehmer sieht private Tour", () => {
    expect(canReadTour(A, tour({ participantIds: [A] }))).toBe(true);
  });

  it("Gruppenfreigabe greift bei visibility=groups fuer Mitglieder", () => {
    const t = tour({ visibility: "groups", sharedGroupIds: ["g1"] });
    expect(canReadTour(A, t, ["g1"])).toBe(true);
    expect(canReadTour(C, t, ["g2"])).toBe(false);
    expect(canReadTour(C, t)).toBe(false);
  });

  it("Gruppenfreigabe wirkt nicht, solange die Tour privat ist", () => {
    expect(canReadTour(A, tour({ visibility: "private", sharedGroupIds: ["g1"] }), ["g1"])).toBe(false);
  });

  it("all_users: jeder angemeldete Nutzer", () => {
    expect(canReadTour(C, tour({ visibility: "all_users" }))).toBe(true);
  });
});

describe("canEditTour", () => {
  it("nur Besitzer", () => {
    expect(canEditTour(B, tour())).toBe(true);
    expect(canEditTour(A, tour({ participantIds: [A], visibility: "all_users" }))).toBe(false);
    expect(canEditTour(null, tour())).toBe(false);
  });
});

describe("weitere Regeln", () => {
  it("Teilnahme nur selbst beantworten", () => {
    expect(canRespondToParticipation(A, { userId: A })).toBe(true);
    expect(canRespondToParticipation(B, { userId: A })).toBe(false);
  });

  it("Gruppe verwalten: Owner oder Admin", () => {
    const members = [
      { userId: A, role: "owner" as const },
      { userId: B, role: "member" as const },
    ];
    expect(canManageGroup({ id: A }, members)).toBe(true);
    expect(canManageGroup({ id: B }, members)).toBe(false);
    expect(canManageGroup({ id: C, isAdmin: true }, members)).toBe(true);
    expect(canManageGroup(null, members)).toBe(false);
  });

  it("eigene Huette: Ersteller oder Admin", () => {
    expect(canEditCustomHut({ id: A }, { createdBy: A })).toBe(true);
    expect(canEditCustomHut({ id: B }, { createdBy: A })).toBe(false);
    expect(canEditCustomHut({ id: B, isAdmin: true }, { createdBy: A })).toBe(true);
  });
});
