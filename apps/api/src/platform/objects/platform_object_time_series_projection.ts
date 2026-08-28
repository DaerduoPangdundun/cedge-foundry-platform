import type {
  PlatformObjectQueryResponse,
  PlatformObjectRecord,
  PlatformObjectTimeSeriesSample
} from "#shared/objects";

export function projectPlatformObjectQueryTimeSeries(
  response: PlatformObjectQueryResponse,
  buckets: number | undefined
): PlatformObjectQueryResponse {
  if (buckets === undefined) return response;
  let truncated = false;
  const records = response.items.map((record) => {
    const projected = projectPlatformObjectRecordTimeSeries(record, buckets);
    if (projected !== record) truncated = true;
    return projected;
  });
  return {
    ...response,
    items: records,
    timeSeriesProjection: {
      buckets,
      truncated
    }
  };
}

export function projectPlatformObjectRecordTimeSeries(
  record: PlatformObjectRecord,
  buckets: number
): PlatformObjectRecord {
  if (!record.timeSeries) return record;
  let changed = false;
  const properties = Object.fromEntries(
    Object.entries(record.timeSeries.properties).map(([propertyId, samples]) => {
      const projected = downsamplePlatformObjectTimeSeries(samples, buckets);
      if (projected !== samples) changed = true;
      return [propertyId, projected];
    })
  );
  return changed
    ? {
        ...record,
        timeSeries: { properties }
      }
    : record;
}

export function downsamplePlatformObjectTimeSeries(
  samples: PlatformObjectTimeSeriesSample[],
  buckets: number
): PlatformObjectTimeSeriesSample[] {
  if (samples.length <= buckets) return samples;
  if (buckets === 1) return [samples.at(-1)!];
  const lastIndex = samples.length - 1;
  return Array.from({ length: buckets }, (_, bucketIndex) => {
    const sampleIndex = Math.round(
      (bucketIndex * lastIndex) / (buckets - 1)
    );
    return samples[sampleIndex]!;
  });
}
