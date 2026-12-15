/**
 * Postgres-Enums, abgeleitet aus den `as const`-Arrays in `lib/types.ts`.
 * Neue Werte: Array in types.ts erweitern, dann `npm run db:generate`.
 * (Tourtyp und Schwierigkeitsskala sind bewusst `text`, siehe types.ts.)
 */
import { pgEnum } from "drizzle-orm/pg-core";
import {
  CUSTOM_HUT_TYPES,
  GROUP_ROLES,
  HUT_STAY_KINDS,
  JOB_STATES,
  PARTICIPANT_STATUSES,
  SEASONS,
  STRAVA_INBOX_STATES,
  TOUR_SOURCES,
  TOUR_STATUSES,
  TOUR_VISIBILITIES,
  WEATHER_SOURCES,
} from "../../types";

export const tourStatusEnum = pgEnum("tour_status", TOUR_STATUSES);
export const tourSourceEnum = pgEnum("tour_source", TOUR_SOURCES);
export const tourVisibilityEnum = pgEnum("tour_visibility", TOUR_VISIBILITIES);
export const participantStatusEnum = pgEnum("participant_status", PARTICIPANT_STATUSES);
export const groupRoleEnum = pgEnum("group_role", GROUP_ROLES);
export const weatherSourceEnum = pgEnum("weather_source", WEATHER_SOURCES);
export const hutStayKindEnum = pgEnum("hut_stay_kind", HUT_STAY_KINDS);
export const seasonEnum = pgEnum("season", SEASONS);
export const customHutTypeEnum = pgEnum("custom_hut_type", CUSTOM_HUT_TYPES);
export const stravaInboxStateEnum = pgEnum("strava_inbox_state", STRAVA_INBOX_STATES);
export const jobStateEnum = pgEnum("job_state", JOB_STATES);
