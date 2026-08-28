import type {
  PlatformObjectFilterExpression,
  PlatformObjectLinkedObjectFilterTerm,
  PlatformObjectLinkedPropertyFilterTerm,
  PlatformObjectLinkFilterTerm,
  PlatformObjectSpatialPointFilterTerm,
  PlatformObjectSpatialShapeFilterTerm,
  PlatformObjectSpatialTrackFilterTerm
} from "#shared/objects";
import { postgresObjectPropertyFilterPredicates } from "./platform_object_property_filter_sql.js";
import { serializedPostgresJsonbValue } from "./platform_persistence_postgres_jsonb_batches.js";

export function postgresObjectFilterExpressionPredicate(
  expression: PlatformObjectFilterExpression | undefined,
  params: unknown[],
  objectAlias = "objects"
): string | undefined {
  if (!expression) return undefined;
  const state = { alias: 0 };
  return compileExpression(expression, params, objectAlias, state);
}

function compileExpression(
  expression: PlatformObjectFilterExpression,
  params: unknown[],
  objectAlias: string,
  state: { alias: number }
): string {
  if (expression.kind === "group") {
    const clauses = expression.clauses.map((clause) =>
      compileExpression(clause, params, objectAlias, state)
    );
    return `(${clauses.join(expression.operator === "and" ? " and " : " or ")})`;
  }
  if (expression.kind === "not") {
    return `not (${compileExpression(expression.clause, params, objectAlias, state)})`;
  }
  if (expression.kind === "property") {
    return postgresObjectPropertyFilterPredicates({
      [expression.propertyId]: {
        operator: expression.operator,
        value: expression.value,
        fuzziness: expression.fuzziness
      }
    }, params, `${objectAlias}.property_text`, `${objectAlias}.payload -> 'properties'`)[0]!;
  }
  if (expression.kind === "time_series") {
    return compileTimeSeries(expression, params, objectAlias);
  }
  if (expression.kind === "object_ids") {
    params.push(expression.objectIds);
    return `${objectAlias}.object_id = any($${params.length}::text[])`;
  }
  if (expression.kind === "spatial_point") {
    return compileSpatialPoint(expression, params, objectAlias, state);
  }
  if (expression.kind === "spatial_shape") {
    return compileSpatialShape(expression, params, objectAlias);
  }
  if (expression.kind === "spatial_track") {
    return compileSpatialTrack(expression, params, objectAlias, state);
  }
  if (expression.kind === "link") {
    return compileLinkExistence(expression, params, objectAlias, state);
  }
  if (expression.kind === "linked_property") {
    return compileLinkedProperty(expression, params, objectAlias, state);
  }
  return compileLinkedObject(expression, params, objectAlias, state);
}

function compileTimeSeries(
  expression: Extract<PlatformObjectFilterExpression, { kind: "time_series" }>,
  params: unknown[],
  objectAlias: string
): string {
  const source = postgresObjectTimeSeriesValueExpression(
    params,
    objectAlias,
    expression.propertyId,
    expression
  );
  if (expression.operator === "has_property") return `(${source}) is not null`;
  if (expression.operator === "not_has_property") return `(${source}) is null`;
  if (expression.operator === "in") {
    params.push((Array.isArray(expression.value) ? expression.value : [expression.value]).map(Number));
    return `((${source}) #>> '{}')::numeric = any($${params.length}::numeric[])`;
  }
  params.push(expression.value);
  const valueParam = params.length;
  let operator: string;
  if (expression.operator === "equals") operator = "=";
  else if (expression.operator === "not_equals") operator = "<>";
  else if (expression.operator === "lt") operator = "<";
  else if (expression.operator === "lte") operator = "<=";
  else if (expression.operator === "gt") operator = ">";
  else if (expression.operator === "gte") operator = ">=";
  else throw new Error("Unsupported time-series filter operator.");
  return `((${source}) #>> '{}')::numeric ${operator} $${valueParam}::numeric`;
}

export function postgresObjectTimeSeriesValueExpression(
  params: unknown[],
  objectAlias: string,
  propertyId: string,
  selection: { selectedTime: string; rangeStart?: string; rangeEnd?: string }
): string {
  params.push(propertyId, selection.selectedTime, selection.rangeStart ?? null, selection.rangeEnd ?? null);
  const propertyParam = params.length - 3;
  const selectedTimeParam = params.length - 2;
  const rangeStartParam = params.length - 1;
  const rangeEndParam = params.length;
  const samples = `${objectAlias}.payload -> 'timeSeries' -> 'properties' -> $${propertyParam}`;
  return `(select sample.value -> 'value'
    from jsonb_array_elements(
      case when jsonb_typeof(${samples}) = 'array' then ${samples} else '[]'::jsonb end
    ) sample(value)
    cross join lateral (values (
      case
        when pg_input_is_valid(sample.value ->> 'timestamp', 'timestamp with time zone')
        then (sample.value ->> 'timestamp')::timestamptz
      end
    )) sample_time(value)
    where jsonb_typeof(sample.value -> 'value') = 'number'
      and sample_time.value <= $${selectedTimeParam}::timestamptz
      and ($${rangeStartParam}::timestamptz is null or sample_time.value >= $${rangeStartParam}::timestamptz)
      and ($${rangeEndParam}::timestamptz is null or sample_time.value <= $${rangeEndParam}::timestamptz)
    order by sample_time.value desc
    limit 1)`;
}

function compileSpatialPoint(
  expression: PlatformObjectSpatialPointFilterTerm,
  params: unknown[],
  objectAlias: string,
  state: { alias: number }
): string {
  const spatialAlias = nextAlias("spatial_point_filter", state);
  params.push(expression.longitudePropertyId, expression.latitudePropertyId);
  const longitudePropertyParam = params.length - 1;
  const latitudePropertyParam = params.length;
  let predicate: string;
  if (expression.operator === "within_distance") {
    params.push(expression.center[0], expression.center[1], expression.distanceMeters);
    predicate = `st_dwithin(
        ${spatialAlias}.position::geography,
        st_setsrid(st_makepoint($${params.length - 2}, $${params.length - 1}), 4326)::geography,
        $${params.length}
      )`;
  } else if (expression.operator === "within_bounds") {
    params.push(
      expression.bounds.south,
      expression.bounds.north,
      expression.bounds.west,
      expression.bounds.east
    );
    const southParam = params.length - 3;
    const northParam = params.length - 2;
    const westParam = params.length - 1;
    const eastParam = params.length;
    predicate = expression.bounds.west <= expression.bounds.east
      ? `${spatialAlias}.position && st_makeenvelope($${westParam}, $${southParam}, $${eastParam}, $${northParam}, 4326)`
      : `(${spatialAlias}.position && st_makeenvelope($${westParam}, $${southParam}, 180, $${northParam}, 4326)
          or ${spatialAlias}.position && st_makeenvelope(-180, $${southParam}, $${eastParam}, $${northParam}, 4326))`;
  } else if (expression.operator === "within_polygon") {
    params.push(serializedPostgresJsonbValue({
      type: "Polygon",
      coordinates: [expression.polygon]
    }, { valueLabel: "object spatial polygon filter" }).json);
    predicate = `st_covers(
        st_setsrid(st_geomfromgeojson($${params.length}), 4326),
        ${spatialAlias}.position
      )`;
  } else {
    params.push(serializedPostgresJsonbValue(expression.geometry, {
      valueLabel: "object spatial geometry filter"
    }).json);
    const queryGeometry = `st_setsrid(st_geomfromgeojson($${params.length}), 4326)`;
    if (expression.operator === "intersects_geometry") {
      predicate = `st_intersects(${queryGeometry}, ${spatialAlias}.position)`;
    } else {
      params.push(expression.distanceMeters);
      predicate = `st_dwithin(
        ${spatialAlias}.position::geography,
        ${queryGeometry}::geography,
        $${params.length}
      )`;
    }
  }
  return `exists (
    select 1
    from platform_active_indexed_object_spatial_points ${spatialAlias}
    where ${spatialAlias}.organization_id = ${objectAlias}.organization_id
      and ${spatialAlias}.space_id = ${objectAlias}.space_id
      and ${spatialAlias}.namespace = ${objectAlias}.namespace
      and ${spatialAlias}.snapshot_id = ${objectAlias}.snapshot_id
      and ${spatialAlias}.object_key = ${objectAlias}.object_key
      and ${spatialAlias}.longitude_property_id = $${longitudePropertyParam}
      and ${spatialAlias}.latitude_property_id = $${latitudePropertyParam}
      and ${predicate}
  )`;
}

function compileSpatialShape(
  expression: PlatformObjectSpatialShapeFilterTerm,
  params: unknown[],
  objectAlias: string
): string {
  params.push(expression.propertyId);
  const propertyParam = params.length;
  params.push(serializedPostgresJsonbValue(expression.geometry, {
    valueLabel: "object spatial shape filter"
  }).json);
  const queryGeometry = `st_setsrid(st_geomfromgeojson($${params.length}), 4326)`;
  const property = `${objectAlias}.payload -> 'properties' -> $${propertyParam}`;
  const propertyGeometryJson = `(case
    when jsonb_typeof(${property}) = 'string' then ${property} #>> '{}'
    when ${property} ->> 'type' = 'Feature' then (${property} -> 'geometry')::text
    else ${property}::text
  end)`;
  const propertyGeometry = `st_setsrid(st_geomfromgeojson(${propertyGeometryJson}), 4326)`;
  if (expression.operator === "intersects_geometry") {
    return `(${property} is not null and st_intersects(${propertyGeometry}, ${queryGeometry}))`;
  }
  params.push(expression.distanceMeters);
  return `(${property} is not null and st_dwithin(
    ${propertyGeometry}::geography,
    ${queryGeometry}::geography,
    $${params.length}
  ))`;
}

function compileSpatialTrack(
  expression: PlatformObjectSpatialTrackFilterTerm,
  params: unknown[],
  objectAlias: string,
  state: { alias: number }
): string {
  const spatialAlias = nextAlias("spatial_track_filter", state);
  params.push(
    expression.latitudeTimeSeriesPropertyId,
    expression.longitudeTimeSeriesPropertyId,
    serializedPostgresJsonbValue(expression.geometry, {
      valueLabel: "object spatial track geometry filter"
    }).json
  );
  const latitudePropertyParam = params.length - 2;
  const longitudePropertyParam = params.length - 1;
  const queryGeometry = `st_setsrid(st_geomfromgeojson($${params.length}), 4326)`;
  let predicate: string;
  if (expression.operator === "intersects_geometry") {
    predicate = `st_intersects(${queryGeometry}, ${spatialAlias}.geometry)`;
  } else {
    params.push(expression.distanceMeters);
    predicate = `st_dwithin(
        ${spatialAlias}.geometry::geography,
        ${queryGeometry}::geography,
        $${params.length}
      )`;
  }
  return `exists (
    select 1
    from platform_active_indexed_object_spatial_tracks ${spatialAlias}
    where ${spatialAlias}.organization_id = ${objectAlias}.organization_id
      and ${spatialAlias}.space_id = ${objectAlias}.space_id
      and ${spatialAlias}.namespace = ${objectAlias}.namespace
      and ${spatialAlias}.snapshot_id = ${objectAlias}.snapshot_id
      and ${spatialAlias}.object_key = ${objectAlias}.object_key
      and ${spatialAlias}.latitude_time_series_property_id = $${latitudePropertyParam}
      and ${spatialAlias}.longitude_time_series_property_id = $${longitudePropertyParam}
      and ${predicate}
  )`;
}

function compileLinkExistence(
  expression: PlatformObjectLinkFilterTerm,
  params: unknown[],
  objectAlias: string,
  state: { alias: number }
): string {
  const linkAlias = nextAlias("object_link_filter", state);
  params.push(expression.linkTypeId);
  const exists = `exists (
    select 1
    from platform_active_object_links_view ${linkAlias}
    where ${linkScope(linkAlias, objectAlias)}
      and ${linkAlias}.link_type_id = $${params.length}
      and ${linkEndpoint(linkAlias, objectAlias, expression.direction)}
  )`;
  return expression.operator === "not_has" ? `not ${exists}` : exists;
}

function compileLinkedProperty(
  expression: PlatformObjectLinkedPropertyFilterTerm,
  params: unknown[],
  objectAlias: string,
  state: { alias: number }
): string {
  const linkAlias = nextAlias("object_link_filter", state);
  const linkedAlias = nextAlias("linked_object_filter", state);
  params.push(expression.linkTypeId, expression.linkedObjectTypeId);
  const linkTypeParam = params.length - 1;
  const objectTypeParam = params.length;
  const propertyPredicate = postgresObjectPropertyFilterPredicates({
    [expression.propertyId]: {
      operator: expression.operator,
      value: expression.value,
      fuzziness: expression.fuzziness
    }
  }, params, `${linkedAlias}.property_text`, `${linkedAlias}.payload -> 'properties'`)[0]!;
  return `exists (
    select 1
    from platform_active_object_links_view ${linkAlias}
    join platform_active_indexed_objects_view ${linkedAlias}
      on ${linkedObjectJoin(linkAlias, linkedAlias, expression.direction)}
     and ${linkedAlias}.organization_id = ${linkAlias}.organization_id
     and ${linkedAlias}.space_id = ${linkAlias}.space_id
     and ${linkedAlias}.namespace = ${linkAlias}.namespace
     and ${linkedAlias}.object_type_id = $${objectTypeParam}
    where ${linkScope(linkAlias, objectAlias)}
      and ${linkAlias}.link_type_id = $${linkTypeParam}
      and ${linkEndpoint(linkAlias, objectAlias, expression.direction)}
      and ${propertyPredicate}
  )`;
}

function compileLinkedObject(
  expression: PlatformObjectLinkedObjectFilterTerm,
  params: unknown[],
  objectAlias: string,
  state: { alias: number }
): string {
  const linkAlias = nextAlias("object_link_filter", state);
  params.push(expression.linkTypeId, expression.linkedObjectTypeId, expression.objectIds);
  const linkTypeParam = params.length - 2;
  const objectTypeParam = params.length - 1;
  const objectIdsParam = params.length;
  const linkedTypeColumn = expression.direction === "outgoing"
    ? `${linkAlias}.target_object_type_id`
    : `${linkAlias}.source_object_type_id`;
  const linkedIdColumn = expression.direction === "outgoing"
    ? `${linkAlias}.target_object_id`
    : `${linkAlias}.source_object_id`;
  return `exists (
    select 1
    from platform_active_object_links_view ${linkAlias}
    where ${linkScope(linkAlias, objectAlias)}
      and ${linkAlias}.link_type_id = $${linkTypeParam}
      and ${linkEndpoint(linkAlias, objectAlias, expression.direction)}
      and ${linkedTypeColumn} = $${objectTypeParam}
      and ${linkedIdColumn} = any($${objectIdsParam}::text[])
  )`;
}

function linkScope(linkAlias: string, objectAlias: string): string {
  return `${linkAlias}.organization_id = ${objectAlias}.organization_id
      and ${linkAlias}.space_id = ${objectAlias}.space_id
      and ${linkAlias}.namespace = ${objectAlias}.namespace`;
}

function linkEndpoint(
  linkAlias: string,
  objectAlias: string,
  direction: "outgoing" | "incoming"
): string {
  if (direction === "incoming") {
    return `${linkAlias}.target_object_type_id = ${objectAlias}.object_type_id
      and ${linkAlias}.target_object_id = ${objectAlias}.object_id`;
  }
  return `${linkAlias}.source_object_type_id = ${objectAlias}.object_type_id
      and ${linkAlias}.source_object_id = ${objectAlias}.object_id`;
}

function linkedObjectJoin(
  linkAlias: string,
  linkedAlias: string,
  direction: "outgoing" | "incoming"
): string {
  return direction === "outgoing"
    ? `${linkedAlias}.object_id = ${linkAlias}.target_object_id`
    : `${linkedAlias}.object_id = ${linkAlias}.source_object_id`;
}

function nextAlias(prefix: string, state: { alias: number }): string {
  state.alias += 1;
  return `${prefix}_${state.alias}`;
}
