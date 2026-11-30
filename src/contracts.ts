export interface Timed {
  timestamp: string;
  elapsed_time: number;
}

export interface Position {
  latitude: number;
  longitude: number;
}

export interface RawSample extends Position, Timed {
  accuracy: number | null;
  altitude: number | null;
  altitude_accuracy: number | null;
  heading: number | null;
  speed: number | null;
}

export interface RouteSample extends RawSample {
  instant_speed: number | null;
  distance: number;
  gap: boolean;
  moving: boolean;
  moving_time: number;
  stopped_time: number;
}

export interface Settings {
  language: string; theme: string; frequency: number; accuracy: number;
  smoothing: number; stopSpeed: number; acceleration: boolean; rotation: boolean;
  orientation: boolean; steps: boolean; threshold: number; interval: number;
  filter: number; cadence: number; distance: string; speed: string; wake: boolean;
  photo: number; video: number; audio: number; autoplay: boolean; tiles: boolean;
}

export interface FieldEvent extends Timed {
  type: string;
  from?: number;
}

export interface Session {
  id: string; name: string; participant: string; project: string;
  start: number; end: number | null; state: 'recording' | 'paused' | 'ended';
  version: string; agent: string; settings: Settings;
  raw: RawSample[]; route: RouteSample[]; sensor: unknown[];
  events: FieldEvent[]; media: unknown[];
}

export interface GeoFix extends Position { accuracy?: number | null; gps_accuracy?: number | null }
export interface GeoReading {
  timestamp: number;
  coords: GeoFix & Partial<Pick<GeolocationCoordinates, 'altitude' | 'altitudeAccuracy' | 'heading' | 'speed'>>;
}
