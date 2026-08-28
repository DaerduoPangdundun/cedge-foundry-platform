import type {
  PlatformObjectRecord,
  PlatformObjectSpatialTrackBinding,
  PlatformObjectTimeSeriesSample
} from "#shared/objects";
import type { ObjectType } from "../../../../shared/types";
import { mapGeoshapeIntersectsDrawing } from "../data/mapGeoshapes";
import type { MapCoordinate, MapDrawing } from "../tools/mapTools";

export type MapTrackPoint = {
  timestamp: string;
  timestampMs: number;
  coordinate: MapCoordinate;
  values: Readonly<Record<string, number>>;
};

export type MapObjectTrack = {
  id: string;
  objectTypeId: string;
  objectId: string;
  displayName: string;
  bindingId: string;
  points: MapTrackPoint[];
};

export type MapTrackSegment = MapObjectTrack & {
  segmentIndex: number;
  coordinates: MapCoordinate[];
};

export type MapTrackCurrentPosition = MapObjectTrack & {
  coordinate: MapCoordinate;
  timestamp: string;
  heading: number;
};

/**
 * Tests the published track geometry against a Map drawing.  Track-backed
 * layers are object-rendered, so this operates on the authoritative
 * time-series projection already loaded for the layer and never falls back
 * to a synthetic object or coordinate.
 */
export function mapTrackIntersectsDrawing(
  track: MapObjectTrack,
  drawing: MapDrawing
): boolean {
  if (!track.points.length) return false;
  return mapGeoshapeIntersectsDrawing({
    type: "LineString",
    coordinates: track.points.map((point) => point.coordinate)
  }, drawing);
}

export function mapObjectTracks(
  records: PlatformObjectRecord[],
  objectType: ObjectType,
  trackBindingId: string
): MapObjectTrack[] {
  const binding = objectType.spatial?.trackBindings?.find(
    (candidate) => candidate.bindingId === trackBindingId
  );
  if (!binding) return [];
  return records.flatMap((record) => {
    const points = trackPoints(record, objectType, binding);
    return points.length
      ? [{
          id: `${record.objectTypeId}:${record.objectId}:${binding.bindingId}`,
          objectTypeId: record.objectTypeId,
          objectId: record.objectId,
          displayName: record.displayName?.trim() || record.objectId,
          bindingId: binding.bindingId,
          points
        }]
      : [];
  });
}

export function mapTrackSegments(
  tracks: MapObjectTrack[],
  maxTimeGapSeconds: number
): MapTrackSegment[] {
  const maxGapMs = maxTimeGapSeconds * 1000;
  return tracks.flatMap((track) => {
    const groups: MapTrackPoint[][] = [];
    for (const point of track.points) {
      const current = groups.at(-1);
      const previous = current?.at(-1);
      if (!current || !previous || point.timestampMs - previous.timestampMs > maxGapMs) {
        groups.push([point]);
      } else {
        current.push(point);
      }
    }
    return groups.flatMap((points, segmentIndex) => points.length >= 2
      ? [{
          ...track,
          points,
          segmentIndex,
          coordinates: points.map((point) => point.coordinate)
        }]
      : []);
  });
}

export function mapTrackCurrentPositions(
  tracks: MapObjectTrack[]
): MapTrackCurrentPosition[] {
  return tracks.flatMap((track) => {
    const current = track.points.at(-1);
    if (!current) return [];
    const previous = track.points.at(-2);
    return [{
      ...track,
      coordinate: current.coordinate,
      timestamp: current.timestamp,
      heading: previous ? trackHeading(previous.coordinate, current.coordinate) : 0
    }];
  });
}

export function mapTrackCurrentPositionsAtTime(
  tracks: MapObjectTrack[],
  selectedTime: number | null,
  interpolationMode: "linear" | "last-known",
  maxTimeGapSeconds: number
): MapTrackCurrentPosition[] {
  if (selectedTime === null || !Number.isFinite(selectedTime)) {
    return mapTrackCurrentPositions(tracks);
  }
  const maxGapMs = maxTimeGapSeconds * 1000;
  return tracks.flatMap((track) => {
    const previous = track.points.filter(
      (point) => point.timestampMs <= selectedTime
    ).at(-1);
    const next = track.points.find((point) => point.timestampMs > selectedTime);
    if (
      previous
      && next
      && selectedTime > previous.timestampMs
      && next.timestampMs - previous.timestampMs > maxGapMs
    ) {
      return [];
    }
    return mapTrackCurrentPositions(mapTracksAtTime(
      [track],
      selectedTime,
      interpolationMode,
      maxTimeGapSeconds
    ));
  });
}

export function mapTracksAtTime(
  tracks: MapObjectTrack[],
  selectedTime: number | null,
  interpolationMode: "linear" | "last-known",
  maxTimeGapSeconds: number
): MapObjectTrack[] {
  if (selectedTime === null || !Number.isFinite(selectedTime)) return tracks;
  const maxGapMs = maxTimeGapSeconds * 1000;
  return tracks.flatMap((track) => {
    const history = track.points.filter((point) => point.timestampMs <= selectedTime);
    const previous = history.at(-1);
    const next = track.points.find((point) => point.timestampMs > selectedTime);
    if (
      interpolationMode === "linear"
      && previous
      && next
      && selectedTime > previous.timestampMs
      && next.timestampMs - previous.timestampMs <= maxGapMs
    ) {
      const ratio = (selectedTime - previous.timestampMs)
        / (next.timestampMs - previous.timestampMs);
      history.push({
        timestamp: new Date(selectedTime).toISOString(),
        timestampMs: selectedTime,
        coordinate: [
          previous.coordinate[0] + ((next.coordinate[0] - previous.coordinate[0]) * ratio),
          previous.coordinate[1] + ((next.coordinate[1] - previous.coordinate[1]) * ratio)
        ],
        values: interpolatedTrackValues(previous.values, next.values, ratio)
      });
    }
    return history.length ? [{ ...track, points: history }] : [];
  });
}

export function mapTracksInRange(
  tracks: MapObjectTrack[],
  range: { start: number; end: number } | null
): MapObjectTrack[] {
  if (!range) return tracks;
  return tracks.flatMap((track) => {
    const points = track.points.filter((point) => (
      point.timestampMs >= range.start && point.timestampMs <= range.end
    ));
    return points.length ? [{ ...track, points }] : [];
  });
}

function trackHeading(from: MapCoordinate, to: MapCoordinate): number {
  const toRadians = (value: number) => value * Math.PI / 180;
  const longitudeDelta = toRadians(to[0] - from[0]);
  const fromLatitude = toRadians(from[1]);
  const toLatitude = toRadians(to[1]);
  const y = Math.sin(longitudeDelta) * Math.cos(toLatitude);
  const x = Math.cos(fromLatitude) * Math.sin(toLatitude)
    - Math.sin(fromLatitude) * Math.cos(toLatitude) * Math.cos(longitudeDelta);
  const heading = Math.atan2(y, x) * 180 / Math.PI;
  return (heading + 360) % 360;
}

function trackPoints(
  record: PlatformObjectRecord,
  objectType: ObjectType,
  binding: PlatformObjectSpatialTrackBinding
): MapTrackPoint[] {
  const latitudeSamples = validSamples(
    record.timeSeries?.properties[binding.latitudeTimeSeriesPropertyId]
  );
  const longitudeSamples = validSamples(
    record.timeSeries?.properties[binding.longitudeTimeSeriesPropertyId]
  );
  const longitudeByTimestamp = new Map(
    longitudeSamples.map((sample) => [sample.timestamp, sample])
  );
  const publishedSeries = new Map(
    (objectType.timeSeriesProperties ?? []).map((definition) => [
      definition.propertyId,
      new Map(validSamples(
        record.timeSeries?.properties[definition.propertyId]
      ).map((sample) => [sample.timestamp, sample.value]))
    ])
  );
  return latitudeSamples.flatMap((latitudeSample) => {
    const longitudeSample = longitudeByTimestamp.get(latitudeSample.timestamp);
    if (!longitudeSample) return [];
    const latitude = latitudeSample.value;
    const longitude = longitudeSample.value;
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return [];
    const timestampMs = Date.parse(latitudeSample.timestamp);
    return Number.isFinite(timestampMs)
      ? [{
          timestamp: latitudeSample.timestamp,
          timestampMs,
          coordinate: [longitude, latitude] as MapCoordinate,
          values: Object.fromEntries(
            [...publishedSeries].flatMap(([propertyId, samples]) => {
              const value = samples.get(latitudeSample.timestamp);
              return value === undefined ? [] : [[propertyId, value]];
            })
          )
        }]
      : [];
  }).sort((left, right) => left.timestampMs - right.timestampMs);
}

function interpolatedTrackValues(
  previous: Readonly<Record<string, number>>,
  next: Readonly<Record<string, number>>,
  ratio: number
): Readonly<Record<string, number>> {
  return Object.fromEntries(Object.entries(previous).flatMap(([propertyId, value]) => {
    const nextValue = next[propertyId];
    return nextValue === undefined
      ? []
      : [[propertyId, value + ((nextValue - value) * ratio)]];
  }));
}

function validSamples(
  samples: PlatformObjectTimeSeriesSample[] | undefined
): PlatformObjectTimeSeriesSample[] {
  if (!Array.isArray(samples)) return [];
  return samples.filter((sample) => (
    typeof sample?.timestamp === "string"
    && sample.timestamp.trim().length > 0
    && typeof sample.value === "number"
    && Number.isFinite(sample.value)
  ));
}
