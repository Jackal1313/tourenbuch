export type TrackPoint = {
  lat: number;
  lon: number;
  /** Elevation in metres. */
  ele?: number;
  /** Timestamp, epoch milliseconds. */
  time?: number;
};

export type ParsedTrack = {
  /** metadata name, else first track/route name. */
  name?: string;
  description?: string;
  /** metadata time (epoch ms), else time of the first point. */
  time?: number;
  /** All points of all segments, in file order. */
  points: TrackPoint[];
  /** Same points grouped per trkseg (one group for rte/wpt/FIT). */
  segments: TrackPoint[][];
};

export type TrackStats = {
  pointCount: number;
  distanceM: number;
  ascentM: number;
  descentM: number;
  minEleM?: number;
  maxEleM?: number;
  /** Last minus first timestamp, seconds. */
  durationS?: number;
  /** Seconds spent above the moving-speed threshold. */
  movingTimeS?: number;
  startTime?: number;
  endTime?: number;
  highestPoint?: { lat: number; lon: number; ele: number };
  startPoint?: { lat: number; lon: number; ele?: number };
  endPoint?: { lat: number; lon: number; ele?: number };
};

export type StatsOptions = {
  /** Metres of elevation change ignored as noise (hysteresis). Default 3. */
  elevationThresholdM?: number;
  /** m/s below which a sample counts as a pause. Default 0.5. */
  movingSpeedThreshold?: number;
};

export type BBox = { minLat: number; minLon: number; maxLat: number; maxLon: number };

export type ProfileSample = { d: number; e: number };

export class GpxParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GpxParseError';
  }
}
