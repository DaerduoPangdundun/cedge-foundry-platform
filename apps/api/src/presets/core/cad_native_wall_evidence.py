"""Native wall-face segment witnesses for visual partitioning; no measurement approval."""
import json,math

def _finite_positive(value):
    if isinstance(value, bool):
        raise ValueError('A positive finite measurement is required')
    number = float(value)
    if not math.isfinite(number) or number <= 0:
        raise ValueError('A positive finite measurement is required')
    return number

def wall_source_segments(rows):
    """Keep closed outlines separate; never substitute display tessellation."""
    segments, closed, unsupported, sources = [], [], [], []
    for row in rows:
        if 'WALL' not in row['layer'].upper():
            continue
        handle = row['handle']
        geometry = json.loads(row['geometryJson'])
        kind = row['entityType']
        native_length = _finite_positive(row['length']) if row.get('length') not in [None, ''] else None
        source = {'handle': handle, 'entityType': kind, 'nativeLength': native_length,
                  'role': 'unresolved_wall_layer_geometry', 'segmentIds': []}
        sources.append(source)
        if kind == 'LINE':
            edges = [(geometry['start'], geometry['end'], 0.)]
            is_closed = False
        elif kind in ['LWPOLYLINE', 'POLYLINE']:
            if geometry.get('extrusion', [0, 0, 1]) != [0, 0, 1]:
                unsupported.append({'handle': handle, 'reason': 'non_default_polyline_extrusion'})
                continue
            points = geometry['points']
            is_closed = bool(geometry.get('closed'))
            def xyz(point):
                return [point['x'], point['y'], geometry.get('elevation', 0)] if isinstance(point, dict) else list(point[:3]) + [0] * (3 - len(point[:3]))
            edges = [(xyz(points[i]), xyz(points[(i + 1) % len(points)]),
                      points[i].get('bulge', 0) if isinstance(points[i], dict) else 0)
                     for i in range(len(points) if is_closed else max(0, len(points) - 1))]
        else:
            unsupported.append({'handle': handle, 'reason': 'unsupported_native_wall_entity'})
            continue
        extracted = []
        for index, (a, b, bulge) in enumerate(edges):
            if not all(math.isfinite(v) for v in [*a, *b, bulge]):
                raise ValueError('Non-finite native geometry')
            chord = math.dist(a, b)
            if not chord:
                unsupported.append({'handle': handle, 'edgeIndex': index, 'reason': 'zero_length_edge'})
                continue
            sid = f'{handle}:edge:{index}'
            if bulge:
                # Preserve the exact analytic arc length; do not pair its chord.
                radius = chord * (1 + bulge * bulge) / (4 * abs(bulge))
                length = radius * abs(4 * math.atan(bulge))
                unsupported.append({'handle': handle, 'edgeIndex': index, 'segmentId': sid,
                                    'reason': 'curved_wall_edge_needs_arc_pairing', 'analyticLength': length})
                continue
            if abs(a[2] - b[2]) > 1e-7:
                unsupported.append({'handle': handle, 'edgeIndex': index, 'reason': 'non_planar_wall_edge'})
                continue
            extracted.append({'id': sid, 'handle': handle, 'edgeIndex': index, 'entityType': kind,
                              'start': a, 'end': b, 'sourceLength': chord})
        source['segmentIds'] = [edge['id'] for edge in extracted]
        source['extractedStraightLength'] = math.fsum(edge['sourceLength'] for edge in extracted)
        if is_closed:
            source['role'] = 'closed_structural_outline_pending_classification'
            closed.append({'handle': handle, 'nativePerimeter': native_length, 'segments': extracted,
                           'classification': 'unknown', 'wallCentrelineContribution': 0})
        else:
            source['role'] = 'open_wall_face_candidate'
            segments.extend(extracted)
    return {'segments': segments, 'closedOutlines': closed, 'unsupported': unsupported,
            'sources': sources, 'nativeSourceLength': math.fsum(s['nativeLength'] or 0 for s in sources),
            'physicalRolesConfirmed': False}
