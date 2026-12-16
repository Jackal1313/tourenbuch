/** Drizzle-Relationen fuer `db.query.*` (relationale Abfragen). */
import { relations } from "drizzle-orm";
import { users } from "./auth";
import { hutVisits } from "./huts";
import { stravaInbox } from "./strava";
import {
  routes,
  tourChecklistItems,
  tourDifficulties,
  tourHuts,
  tourPeaks,
  tourPhotos,
  tours,
  tourWeather,
} from "./tours";

export const usersRelations = relations(users, ({ many }) => ({
  tours: many(tours),
}));

export const toursRelations = relations(tours, ({ one, many }) => ({
  owner: one(users, { fields: [tours.ownerId], references: [users.id] }),
  difficulties: many(tourDifficulties),
  peaks: many(tourPeaks),
  weather: one(tourWeather, { fields: [tours.id], references: [tourWeather.tourId] }),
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
