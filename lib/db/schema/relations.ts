/** Drizzle-Relationen fuer `db.query.*` (relationale Abfragen). */
import { relations } from "drizzle-orm";
import { users } from "./auth";
import { groupMembers, groups } from "./groups";
import { hutVisits } from "./huts";
import { stravaInbox } from "./strava";
import {
  routes,
  tourChecklistItems,
  tourDifficulties,
  tourHuts,
  tourParticipants,
  tourPeaks,
  tourPhotos,
  tours,
  tourShares,
  tourWeather,
} from "./tours";

export const usersRelations = relations(users, ({ many }) => ({
  tours: many(tours),
  groupMemberships: many(groupMembers),
}));

export const groupsRelations = relations(groups, ({ many }) => ({
  members: many(groupMembers),
  tourShares: many(tourShares),
}));

export const groupMembersRelations = relations(groupMembers, ({ one }) => ({
  group: one(groups, { fields: [groupMembers.groupId], references: [groups.id] }),
  user: one(users, { fields: [groupMembers.userId], references: [users.id] }),
}));

export const toursRelations = relations(tours, ({ one, many }) => ({
  owner: one(users, { fields: [tours.ownerId], references: [users.id] }),
  difficulties: many(tourDifficulties),
  peaks: many(tourPeaks),
  weather: one(tourWeather, { fields: [tours.id], references: [tourWeather.tourId] }),
  shares: many(tourShares),
  participants: many(tourParticipants),
  photos: many(tourPhotos),
  checklist: many(tourChecklistItems),
  huts: many(tourHuts),
}));

export const tourDifficultiesRelations = relations(tourDifficulties, ({ one }) => ({
  tour: one(tours, { fields: [tourDifficulties.tourId], references: [tours.id] }),
}));

export const tourPeaksRelations = relations(tourPeaks, ({ one }) => ({
  tour: one(tours, { fields: [tourPeaks.tourId], references: [tours.id] }),
  route: one(routes, { fields: [tourPeaks.routeId], references: [routes.id] }),
}));

export const tourSharesRelations = relations(tourShares, ({ one }) => ({
  tour: one(tours, { fields: [tourShares.tourId], references: [tours.id] }),
  group: one(groups, { fields: [tourShares.groupId], references: [groups.id] }),
}));

export const tourParticipantsRelations = relations(tourParticipants, ({ one }) => ({
  tour: one(tours, { fields: [tourParticipants.tourId], references: [tours.id] }),
  user: one(users, { fields: [tourParticipants.userId], references: [users.id] }),
}));

export const tourPhotosRelations = relations(tourPhotos, ({ one }) => ({
  tour: one(tours, { fields: [tourPhotos.tourId], references: [tours.id] }),
}));

export const tourChecklistItemsRelations = relations(tourChecklistItems, ({ one }) => ({
  tour: one(tours, { fields: [tourChecklistItems.tourId], references: [tours.id] }),
}));

export const tourHutsRelations = relations(tourHuts, ({ one }) => ({
  tour: one(tours, { fields: [tourHuts.tourId], references: [tours.id] }),
}));

export const hutVisitsRelations = relations(hutVisits, ({ one }) => ({
  user: one(users, { fields: [hutVisits.userId], references: [users.id] }),
  tour: one(tours, { fields: [hutVisits.tourId], references: [tours.id] }),
}));

export const stravaInboxRelations = relations(stravaInbox, ({ one }) => ({
  tour: one(tours, { fields: [stravaInbox.tourId], references: [tours.id] }),
}));
