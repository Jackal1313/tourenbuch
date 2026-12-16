import { describe, expect, it } from "vitest";
import {
  canAddTourToList,
  canEditChecklist,
  canEditCustomHut,
  canEditHutOverride,
  canEditHutVisit,
  canEditList,
  canEditTour,
  canLinkVisitToTour,
  canManageCompanions,
  canManageShares,
  canManageTourPhotos,
  canMarkTourDone,
  canReadList,
  canReadTour,
  canRemoveSelfAsCompanion,
  canRevokeShareLink,
  type ListAccessInfo,
  type TourAccessInfo,
} from "@/lib/authz";

const A = "user-a";
const B = "user-b";
const C = "user-c";

function tour(overrides: Partial<TourAccessInfo> = {}): TourAccessInfo {
  return { ownerId: B, visibility: "private", sharedUserIds: [], companionUserIds: [], lists: [], ...overrides };
}
function list(overrides: Partial<ListAccessInfo> = {}): ListAccessInfo {
  return { ownerId: B, visibility: "private", sharedUserIds: [], ...overrides };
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

  it("einzeln freigegebener Nutzer sieht private Tour, andere nicht", () => {
    expect(canReadTour(A, tour({ sharedUserIds: [A] }))).toBe(true);
    expect(canReadTour(C, tour({ sharedUserIds: [A] }))).toBe(false);
  });

  it("App-Nutzer-Begleitung sieht die Tour", () => {
    expect(canReadTour(A, tour({ companionUserIds: [A] }))).toBe(true);
    expect(canReadTour(C, tour({ companionUserIds: [A] }))).toBe(false);
  });

  it("Tour in lesbarer Liste ist lesbar", () => {
    expect(canReadTour(A, tour({ lists: [list({ sharedUserIds: [A] })] }))).toBe(true);
    expect(canReadTour(C, tour({ lists: [list({ visibility: "all_users" })] }))).toBe(true);
    expect(canReadTour(C, tour({ lists: [list({ sharedUserIds: [A] })] }))).toBe(false);
    expect(canReadTour(C, tour({ lists: [list()] }))).toBe(false);
  });

  it("Liste eines ANDEREN Besitzers gibt keinen Zugriff (Tour manuell eingefuegt)", () => {
    expect(canReadTour(A, tour({ lists: [list({ ownerId: C, sharedUserIds: [A] })] }))).toBe(false);
    expect(canReadTour(A, tour({ lists: [list({ ownerId: C, visibility: "all_users" })] }))).toBe(false);
    // eine passende Liste des Tour-Besitzers daneben reicht
    expect(canReadTour(A, tour({ lists: [list({ ownerId: C, sharedUserIds: [A] }), list({ sharedUserIds: [A] })] }))).toBe(true);
  });

  it("all_users: jeder angemeldete Nutzer", () => {
    expect(canReadTour(C, tour({ visibility: "all_users" }))).toBe(true);
  });
});

describe("Touren aendern", () => {
  it("bearbeiten, teilen, als gemacht eintragen, Fotos, Packliste, Begleitung: nur Besitzer", () => {
    const shared = tour({ visibility: "all_users", sharedUserIds: [A], companionUserIds: [A] });
    for (const fn of [canEditTour, canManageShares, canMarkTourDone, canManageTourPhotos, canEditChecklist, canManageCompanions]) {
      expect(fn(B, shared)).toBe(true);
      expect(fn(A, shared)).toBe(false);
      expect(fn(null, shared)).toBe(false);
    }
  });

  it("sich selbst als Begleitung entfernen: nur die eingetragene Person", () => {
    expect(canRemoveSelfAsCompanion(A, { userId: A })).toBe(true);
    expect(canRemoveSelfAsCompanion(B, { userId: A })).toBe(false);
    expect(canRemoveSelfAsCompanion(A, { userId: null })).toBe(false);
    expect(canRemoveSelfAsCompanion(null, { userId: null })).toBe(false);
  });
});

describe("Listen", () => {
  it("lesen: Besitzer, freigegebene Nutzer, alle Nutzer", () => {
    expect(canReadList(B, list())).toBe(true);
    expect(canReadList(A, list())).toBe(false);
    expect(canReadList(A, list({ sharedUserIds: [A] }))).toBe(true);
    expect(canReadList(C, list({ visibility: "all_users" }))).toBe(true);
    expect(canReadList(null, list({ visibility: "all_users" }))).toBe(false);
  });

  it("bearbeiten nur Besitzer; nur eigene Touren aufnehmen", () => {
    expect(canEditList(B, list({ sharedUserIds: [A] }))).toBe(true);
    expect(canEditList(A, list({ sharedUserIds: [A] }))).toBe(false);
    expect(canAddTourToList(B, list(), { ownerId: B })).toBe(true);
    expect(canAddTourToList(B, list(), { ownerId: A })).toBe(false);
    expect(canAddTourToList(A, list(), { ownerId: A })).toBe(false);
  });

  it("Link widerrufen: nur Ersteller", () => {
    expect(canRevokeShareLink(B, { createdBy: B })).toBe(true);
    expect(canRevokeShareLink(A, { createdBy: B })).toBe(false);
    expect(canRevokeShareLink(null, { createdBy: B })).toBe(false);
  });
});

describe("weitere Regeln", () => {
  it("eigene Huette: Ersteller oder Admin", () => {
    expect(canEditCustomHut({ id: A }, { createdBy: A })).toBe(true);
    expect(canEditCustomHut({ id: B }, { createdBy: A })).toBe(false);
    expect(canEditCustomHut({ id: B, isAdmin: true }, { createdBy: A })).toBe(true);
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
