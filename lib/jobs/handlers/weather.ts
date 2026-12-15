import "server-only";
import { refreshTourWeather } from "../../weather-service";
import { registerJobHandler } from "../registry";

declare module "../types" {
  interface JobPayloads {
    /** Wetter am Tourtag automatisch holen (Open-Meteo); manuelle Werte bleiben unberuehrt. */
    "weather.fetch": { tourId: string };
  }
}

registerJobHandler("weather.fetch", async ({ tourId }) => {
  await refreshTourWeather(tourId);
});
