import { describe, expect, it, vi } from "vitest";
import {
  buildWeatherUrl,
  estimateSummitTime,
  fetchWeather,
  mapOpenMeteoResponse,
  pickWeatherLocation,
  selectWeatherEndpoint,
  symbolForWeatherCode,
  weatherCodeLabel,
  WeatherFetchError,
} from "@/lib/weather";

const TODAY = "2026-12-15";

describe("Endpunkt-Wahl", () => {
  it("heute und Zukunft -> forecast", () => {
    expect(selectWeatherEndpoint("2026-12-15", TODAY)).toBe("forecast");
    expect(selectWeatherEndpoint("2026-12-30", TODAY)).toBe("forecast");
  });
  it("zu weit in der Zukunft -> keine Daten", () => {
    expect(selectWeatherEndpoint("2026-12-31", TODAY)).toBeNull();
  });
  it("bis 5 Tage zurueck -> historical-forecast", () => {
    expect(selectWeatherEndpoint("2026-12-14", TODAY)).toBe("historical-forecast");
    expect(selectWeatherEndpoint("2026-12-10", TODAY)).toBe("historical-forecast");
  });
  it("aelter als 5 Tage -> archive", () => {
    expect(selectWeatherEndpoint("2026-12-09", TODAY)).toBe("archive");
    expect(selectWeatherEndpoint("2019-07-01", TODAY)).toBe("archive");
  });
});

describe("URL", () => {
  it("setzt Ort, Hoehe, Datum, Zeitzone und die richtige Domain", () => {
    const url = new URL(buildWeatherUrl({ lat: 47.0747, lon: 12.6939, elevationM: 3798, date: "2025-07-10" }, TODAY)!);
    expect(url.host).toBe("archive-api.open-meteo.com");
    expect(url.pathname).toBe("/v1/archive");
    expect(url.searchParams.get("elevation")).toBe("3798");
    expect(url.searchParams.get("start_date")).toBe("2025-07-10");
    expect(url.searchParams.get("end_date")).toBe("2025-07-10");
    expect(url.searchParams.get("timezone")).toBe("Europe/Berlin");
    expect(url.searchParams.get("daily")).toContain("temperature_2m_max");
  });
  it("nutzt die historical-forecast-Domain fuer juengere Tage und Enddatum bei Mehrtagestouren", () => {
    const url = new URL(buildWeatherUrl({ lat: 47, lon: 12, date: "2026-12-12", endDate: "2026-12-13" }, TODAY)!);
    expect(url.host).toBe("historical-forecast-api.open-meteo.com");
    expect(url.searchParams.get("end_date")).toBe("2026-12-13");
    expect(url.searchParams.has("elevation")).toBe(false);
  });
  it("liefert null ausserhalb der Vorhersage", () => {
    expect(buildWeatherUrl({ lat: 1, lon: 1, date: "2027-03-01" }, TODAY)).toBeNull();
  });
});

const hours = (day: string) => Array.from({ length: 24 }, (_, h) => `${day}T${String(h).padStart(2, "0")}:00`);
const RESPONSE = {
  daily: {
    time: ["2025-07-10"],
    temperature_2m_max: [4.2],
    temperature_2m_min: [-3.1],
    precipitation_sum: [2.34],
    snowfall_sum: [1.5],
    wind_speed_10m_max: [42.5],
    wind_gusts_10m_max: [71],
    weather_code: [73],
    cloud_cover_mean: [64.4],
  },
  hourly: {
    time: hours("2025-07-10"),
    temperature_2m: hours("2025-07-10").map((_, h) => h - 5),
    freezing_level_height: hours("2025-07-10").map(() => 3100),
    weather_code: hours("2025-07-10").map(() => 3),
  },
};

describe("Mapping", () => {
  it("uebernimmt Tageswerte", () => {
    const m = mapOpenMeteoResponse(RESPONSE, "archive")!;
    expect(m).toMatchObject({
      tempMin: -3.1,
      tempMax: 4.2,
      precipitationMm: 2.3,
      snowfallCm: 1.5,
      windMaxKmh: 42.5,
      gustsKmh: 71,
      weatherCode: 73,
      symbol: "snow",
      cloudCoverPct: 64,
      tempSummitTime: null,
      freezingLevelM: 3100,
    });
  });
  it("holt Stundenwerte zur Gipfelzeit (Berliner Ortszeit)", () => {
    // 2025-07-10 09:40 Berlin (MESZ) = 07:40 UTC -> Stunde 09 -> Temperatur 4
    const m = mapOpenMeteoResponse(RESPONSE, "archive", new Date("2025-07-10T07:40:00Z"))!;
    expect(m.tempSummitTime).toBe(4);
  });
  it("aggregiert Mehrtagestouren", () => {
    const m = mapOpenMeteoResponse(
      {
        daily: {
          time: ["2026-07-01", "2026-07-02"],
          temperature_2m_max: [10, 14],
          temperature_2m_min: [2, -1],
          precipitation_sum: [1, 4.5],
          snowfall_sum: [0, 0],
          wind_speed_10m_max: [20, 55],
          wind_gusts_10m_max: [30, 80],
          weather_code: [1, 95],
          cloud_cover_mean: [20, 80],
        },
      },
      "archive",
    )!;
    expect(m).toMatchObject({ tempMin: -1, tempMax: 14, precipitationMm: 5.5, windMaxKmh: 55, gustsKmh: 80, weatherCode: 95, symbol: "storm", cloudCoverPct: 50 });
  });
  it("kommt mit Null-Werten (z. B. ERA5 ohne Nullgradgrenze) zurecht", () => {
    const m = mapOpenMeteoResponse(
      { daily: { ...RESPONSE.daily, snowfall_sum: [null] }, hourly: { time: hours("2025-07-10"), temperature_2m: hours("2025-07-10").map(() => null), freezing_level_height: hours("2025-07-10").map(() => null) } },
      "archive",
      new Date("2025-07-10T07:40:00Z"),
    )!;
    expect(m.snowfallCm).toBeNull();
    expect(m.freezingLevelM).toBeNull();
    expect(m.tempSummitTime).toBeNull();
  });
  it("liefert null ohne Tagesdaten", () => {
    expect(mapOpenMeteoResponse({}, "forecast")).toBeNull();
  });
});

describe("Wettercodes", () => {
  it("bildet auf Symbole ab", () => {
    expect(symbolForWeatherCode(0)).toBe("sunny");
    expect(symbolForWeatherCode(2)).toBe("partly_cloudy");
    expect(symbolForWeatherCode(3)).toBe("cloudy");
    expect(symbolForWeatherCode(45)).toBe("fog");
    expect(symbolForWeatherCode(61)).toBe("rain");
    expect(symbolForWeatherCode(81)).toBe("rain");
    expect(symbolForWeatherCode(73)).toBe("snow");
    expect(symbolForWeatherCode(86)).toBe("snow");
    expect(symbolForWeatherCode(96)).toBe("storm");
  });
  it("hat deutsche Texte", () => {
    expect(weatherCodeLabel(95)).toBe("Gewitter");
    expect(weatherCodeLabel(3)).toBe("Bedeckt");
    expect(weatherCodeLabel(null)).toBe("");
  });
});

describe("fetchWeather", () => {
  it("ruft die gewaehlte API auf und mappt", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify(RESPONSE), { status: 200 }));
    const res = await fetchWeather({ lat: 47, lon: 12, date: "2025-07-10" }, fetchFn as unknown as typeof fetch, TODAY);
    expect(res?.endpoint).toBe("archive");
    expect(res?.tempMax).toBe(4.2);
    expect(String((fetchFn.mock.calls[0] as unknown[])[0])).toContain("archive-api.open-meteo.com");
  });
  it("ruft nichts auf, wenn das Datum zu weit voraus liegt", async () => {
    const fetchFn = vi.fn();
    expect(await fetchWeather({ lat: 47, lon: 12, date: "2030-01-01" }, fetchFn as unknown as typeof fetch, TODAY)).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it("wirft WeatherFetchError bei HTTP-Fehlern und Netzfehlern", async () => {
    const bad = vi.fn(async () => new Response("x", { status: 429 }));
    await expect(fetchWeather({ lat: 1, lon: 1, date: "2025-07-10" }, bad as unknown as typeof fetch, TODAY)).rejects.toBeInstanceOf(WeatherFetchError);
    const down = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(fetchWeather({ lat: 1, lon: 1, date: "2025-07-10" }, down as unknown as typeof fetch, TODAY)).rejects.toThrow(/nicht erreichbar/);
  });
});

describe("Wetterort", () => {
  const lookup = (id: number) => (id === 1 ? { lat: 47.07, lon: 12.69, ele: 3798 } : id === 2 ? { lat: 47.0, lon: 12.6, ele: 3000 } : null);
  it("nimmt den hoechsten Gipfel mit bekannten Koordinaten", () => {
    const loc = pickWeatherLocation({ startPoint: [11, 47], maxAltM: 2000 }, [{ osmId: 2, ele: 3000 }, { osmId: 1, ele: 3798 }, { osmId: null, ele: 4000 }], lookup);
    expect(loc).toEqual({ lat: 47.07, lon: 12.69, elevationM: 3798 });
  });
  it("faellt auf den Startpunkt zurueck", () => {
    expect(pickWeatherLocation({ startPoint: [11.1, 47.4], maxAltM: 2100 }, [{ osmId: 99, ele: null }], lookup)).toEqual({ lat: 47.4, lon: 11.1, elevationM: 2100 });
  });
  it("liefert null ohne Ort", () => {
    expect(pickWeatherLocation({ startPoint: null, maxAltM: null }, [], lookup)).toBeNull();
  });
});

describe("Gipfelzeit", () => {
  const start = new Date("2026-07-01T05:00:00Z");
  it("schaetzt aus dem Hoehenprofil", () => {
    const t = estimateSummitTime(start, 10_000, { points: [[0, 1000], [3000, 2500], [10000, 1000]] });
    expect(t?.toISOString()).toBe("2026-07-01T05:50:00.000Z");
  });
  it("ohne Profil die Mitte, ohne Dauer null", () => {
    expect(estimateSummitTime(start, 3600, null)?.toISOString()).toBe("2026-07-01T05:30:00.000Z");
    expect(estimateSummitTime(start, null, null)).toBeNull();
    expect(estimateSummitTime(null, 3600, null)).toBeNull();
  });
});
