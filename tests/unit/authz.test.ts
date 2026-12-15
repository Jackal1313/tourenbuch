import { describe, expect, it } from "vitest";
import {
  canEditChecklist,
  canEditHutOverride,
  canEditHutVisit,
  canLinkVisitToTour,
  canEditCustomHut,
  canEditTour,
  canEditWishlistItem,
  canLeaveGroup,
  canManageGroup,
  canManageParticipants,
  canMarkTourDone,
  canReadTour,
  canRespondToParticipation,
  isGroupMember,
  shareableGroupIds,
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

  it("Gruppe verwalten: nur der Owner, Admins haben keinen Sonderzugriff", () => {
    const members = [
      { userId: A, role: "owner" as const },
      { userId: B, role: "member" as const },
    ];
    expect(canManageGroup({ id: A }, members)).toBe(true);
    expect(canManageGroup({ id: B }, members)).toBe(false);
    expect(canManageGroup({ id: C }, members)).toBe(false);
    expect(canManageGroup(null, members)).toBe(false);
  });

  it("eigene Huette: Ersteller oder Admin", () => {
    expect(canEditCustomHut({ id: A }, { createdBy: A })).toBe(true);
    expect(canEditCustomHut({ id: B }, { createdBy: A })).toBe(false);
    expect(canEditCustomHut({ id: B, isAdmin: true }, { createdBy: A })).toBe(true);
  });
});

describe("Planung (Phase 4)", () => {
  it("Teilnehmer verwalten und als gemacht markieren: nur Besitzer", () => {
    expect(canManageParticipants(B, tour())).toBe(true);
    expect(canManageParticipants(A, tour({ participantIds: [A] }))).toBe(false);
    expect(canMarkTourDone(B, tour())).toBe(true);
    expect(canMarkTourDone(A, tour({ visibility: "all_users" }))).toBe(false);
  });

  it("Packliste: Besitzer und Teilnehmer ohne Absage", () => {
    const t = { ownerId: B, participants: [
      { userId: A, status: "accepted" as const },
      { userId: C, status: "declined" as const },
    ] };
    expect(canEditChecklist(B, t)).toBe(true);
    expect(canEditChecklist(A, t)).toBe(true);
    expect(canEditChecklist(C, t)).toBe(false);
    expect(canEditChecklist("fremd", t)).toBe(false);
    expect(canEditChecklist(null, t)).toBe(false);
  });

  it("Teilen nur an Gruppen, in denen der Besitzer Mitglied ist", () => {
    expect(shareableGroupIds(["g1", "g2", "g1", "g9"], ["g1", "g2", "g3"])).toEqual(["g1", "g2"]);
    expect(shareableGroupIds(["g9"], ["g1"])).toEqual([]);
    expect(shareableGroupIds([], ["g1"])).toEqual([]);
  });

  it("Gruppe verlassen: Mitglied ja, Owner und Fremde nein", () => {
    const members = [
      { userId: A, role: "owner" as const },
      { userId: B, role: "member" as const },
    ];
    expect(canLeaveGroup(B, members)).toBe(true);
    expect(canLeaveGroup(A, members)).toBe(false);
    expect(canLeaveGroup(C, members)).toBe(false);
    expect(isGroupMember(B, members)).toBe(true);
    expect(isGroupMember(C, members)).toBe(false);
  });

  it("Wunschliste: nur eigene Eintraege", () => {
    expect(canEditWishlistItem(A, { userId: A })).toBe(true);
    expect(canEditWishlistItem(B, { userId: A })).toBe(false);
    expect(canEditWishlistItem(null, { userId: A })).toBe(false);
  });
});

describe("Huettenbesuche", () => {
  const visit = { userId: B, tourId: null as string | null };

  it("aendern/loeschen nur der Besitzer, auch bei Tour-Bindung", () => {
    expect(canEditHutVisit(A, { userId: B })).toBe(false);
    expect(canEditHutVisit(B, visit)).toBe(true);
    expect(canEditHutVisit(A, visit)).toBe(false);
    expect(canEditHutVisit(null, visit)).toBe(false);
  });

  it("Tour verknuepfen nur mit lesbarer Tour; Korrekturen fuer jeden angemeldeten Nutzer", () => {
    expect(canLinkVisitToTour(A, true)).toBe(true);
    expect(canLinkVisitToTour(A, false)).toBe(false);
    expect(canLinkVisitToTour(null, true)).toBe(false);
    expect(canEditHutOverride(A)).toBe(true);
    expect(canEditHutOverride(null)).toBe(false);
  });
});
