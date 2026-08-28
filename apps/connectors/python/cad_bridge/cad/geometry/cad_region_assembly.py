"""Assemble closed planar regions from exploded line networks.

天正/T3 exports explode room boundaries into independent LINE entities that
merely share endpoints, so closed-outline detection finds nothing on real
production drawings. This module rebuilds bounded faces from the shared-
endpoint graph using the classic angular-sweep face walk: every undirected
edge is traversed in both directions exactly once, and the next edge is
always the first neighbour encountered when rotating clockwise from the
incoming direction. Each completed walk is one bounded face of the planar
subdivision — a candidate room outline for the space detector.

The assembly never mutates or reclassifies source geometry; it only derives
additional closed polygons, so downstream area bands, label containment, and
container filtering stay authoritative.
"""

from __future__ import annotations

import math
from collections import defaultdict
from typing import Any, Iterable

from cad.core.cad_common import finite_number

REGION_ASSEMBLY_METHOD_VERSION = "endpoint-graph-angular-face-walk-v1"
REGION_MAX_SEGMENTS = 4000
REGION_MAX_FACES = 600
REGION_MAX_FACE_EDGES = 96
REGION_VERTEX_QUANTUM_FACTOR = 1e-4
REGION_LEAF_CLOSURE_TOLERANCE_FACTOR = 0.12
REGION_MAX_CLOSURE_EDGES = 256
Segment = tuple[float, float, float, float]
Point = tuple[float, float]


def _clean_segments(segments: Iterable[tuple[Any, Any]]) -> list[tuple[Point, Point, float]]:
    cleaned: list[tuple[Point, Point, float]] = []
    for start, end in segments:
        if not isinstance(start, (tuple, list)) or not isinstance(end, (tuple, list)):
            continue
        if len(start) < 2 or len(end) < 2:
            continue
        sx, sy = finite_number(start[0]), finite_number(start[1])
        ex, ey = finite_number(end[0]), finite_number(end[1])
        if None in (sx, sy, ex, ey):
            continue
        length = math.hypot(ex - sx, ey - sy)
        if length <= 1e-12:
            continue
        cleaned.append(((sx, sy), (ex, ey), length))
    return cleaned


def _polygon_signed_area(points: list[Point]) -> float:
    total = 0.0
    count = len(points)
    for index in range(count):
        x1, y1 = points[index]
        x2, y2 = points[(index + 1) % count]
        total += x1 * y2 - x2 * y1
    return total / 2.0


def _drop_collinear(points: list[Point]) -> list[Point]:
    if len(points) < 3:
        return points
    kept: list[Point] = []
    count = len(points)
    for index in range(count):
        previous = kept[-1] if kept else points[(index - 1) % count]
        current = points[index]
        following = points[(index + 1) % count]
        cross = (
            (current[0] - previous[0]) * (following[1] - previous[1])
            - (current[1] - previous[1]) * (following[0] - previous[0])
        )
        span = math.hypot(following[0] - previous[0], following[1] - previous[1])
        if span <= 0.0:
            continue
        if abs(cross) / span <= max(span, 1.0) * 1e-9:
            continue
        kept.append(current)
    return kept if len(kept) >= 3 else points


def _split_segments_at_touching_endpoints(
    cleaned: list[tuple[Point, Point, float]],
    quantum: float,
) -> list[tuple[Point, Point]]:
    """Split segments wherever another segment's endpoint lands on them.

    天正 exports draw walls as long single lines with partition walls touching
    their interior, so T-junctions must become real graph vertices before the
    face walk runs; otherwise shared-wall rooms collapse into one face.
    """
    endpoints: list[Point] = []
    seen: set[tuple[int, int]] = set()
    for start, end, _length in cleaned:
        for point in (start, end):
            marker = (round(point[0] / max(quantum, 1e-12)), round(point[1] / max(quantum, 1e-12)))
            if marker in seen:
                continue
            seen.add(marker)
            endpoints.append(point)
    split_points_per_segment: list[list[float]] = [[] for _ in cleaned]
    for point in endpoints:
        for index, (start, end, _length) in enumerate(cleaned):
            dx, dy = end[0] - start[0], end[1] - start[1]
            span_squared = dx * dx + dy * dy
            if span_squared <= 1e-18:
                continue
            offset_x, offset_y = point[0] - start[0], point[1] - start[1]
            # Cheap bounding-box rejection before the exact projection math.
            if not (
                min(start[0], end[0]) - quantum <= point[0] <= max(start[0], end[0]) + quantum
                and min(start[1], end[1]) - quantum <= point[1] <= max(start[1], end[1]) + quantum
            ):
                continue
            parameter = (offset_x * dx + offset_y * dy) / span_squared
            if parameter <= 1e-9 or parameter >= 1.0 - 1e-9:
                continue
            nearest_x = start[0] + parameter * dx
            nearest_y = start[1] + parameter * dy
            if math.hypot(point[0] - nearest_x, point[1] - nearest_y) > quantum * 2.0:
                continue
            split_points_per_segment[index].append(parameter)
    result: list[tuple[Point, Point]] = []
    for index, (start, end, _length) in enumerate(cleaned):
        parameters = sorted(set(split_points_per_segment[index]))
        cursor = start
        for parameter in parameters:
            nxt = (
                start[0] + parameter * (end[0] - start[0]),
                start[1] + parameter * (end[1] - start[1]),
            )
            if math.hypot(nxt[0] - cursor[0], nxt[1] - cursor[1]) > quantum:
                result.append((cursor, nxt))
                cursor = nxt
        if math.hypot(end[0] - cursor[0], end[1] - cursor[1]) > quantum:
            result.append((cursor, end))
    return result


class _VertexRegistry:
    """Snap endpoints to nearby existing vertices using a spatial hash.

    Exact cell-key matching fails when near-coincident endpoints straddle a
    quantization boundary (common on large-coordinate sheets with millimetre
    gaps), so each point resolves against the nine neighbouring cells first.
    """

    def __init__(self, snap: float) -> None:
        self.snap = max(snap, 1e-9)
        self.points: list[Point] = []
        self._cells: dict[tuple[int, int], list[int]] = defaultdict(list)

    def _cell(self, x: float, y: float) -> tuple[int, int]:
        return (math.floor(x / self.snap), math.floor(y / self.snap))

    def resolve(self, x: float, y: float) -> int:
        cell_x, cell_y = self._cell(x, y)
        best_index: int | None = None
        best_distance = self.snap * 2.0
        for delta_x in (-1, 0, 1):
            for delta_y in (-1, 0, 1):
                for index in self._cells.get((cell_x + delta_x, cell_y + delta_y), []):
                    px, py = self.points[index]
                    distance = math.hypot(px - x, py - y)
                    if distance < best_distance:
                        best_distance = distance
                        best_index = index
        if best_index is not None:
            return best_index
        index = len(self.points)
        self.points.append((x, y))
        self._cells[self._cell(x, y)].append(index)
        return index


def assemble_region_outlines(segments: Iterable[tuple[Any, Any]]) -> list[list[Point]]:
    """Return closed polygons formed by shared-endpoint line networks."""
    cleaned = _clean_segments(segments)
    if not cleaned:
        return []
    if len(cleaned) > REGION_MAX_SEGMENTS:
        cleaned = cleaned[:REGION_MAX_SEGMENTS]
    median_length = sorted(item[2] for item in cleaned)[len(cleaned) // 2]
    quantum = max(median_length * REGION_VERTEX_QUANTUM_FACTOR, 1e-6)
    pieces = _split_segments_at_touching_endpoints(cleaned, quantum)

    registry = _VertexRegistry(quantum * 8.0)
    neighbours: dict[int, set[int]] = defaultdict(set)
    edges: set[frozenset[int]] = set()

    for start, end in pieces:
        start_key = registry.resolve(*start)
        end_key = registry.resolve(*end)
        if start_key == end_key:
            continue
        edge = frozenset((start_key, end_key))
        if edge in edges:
            continue
        edges.add(edge)
        neighbours[start_key].add(end_key)
        neighbours[end_key].add(start_key)

    if not edges:
        return []

    # Drafting reality: wall chains are interrupted by door openings and small
    # stubs (often an exact drafting constant), so the endpoint graph is a
    # forest even though rooms exist. Close the graph by greedily pairing
    # degree-1 endpoints within a tolerance far below door width; interior
    # vertices never participate, and each leaf closes at most once.
    closure_tolerance = max(median_length * REGION_LEAF_CLOSURE_TOLERANCE_FACTOR, quantum * 16.0)
    leaves = sorted(key for key, members in neighbours.items() if len(members) == 1)
    paired: set[int] = set()
    closure_edges = 0
    for left in leaves:
        if left in paired:
            continue
        lx, ly = registry.points[left]
        best: int | None = None
        best_distance = closure_tolerance
        for right in leaves:
            if right == left or right in paired:
                continue
            rx, ry = registry.points[right]
            distance = math.hypot(rx - lx, ry - ly)
            if distance < best_distance:
                best_distance = distance
                best = right
        if best is None:
            continue
        edge = frozenset((left, best))
        edges.add(edge)
        neighbours[left].add(best)
        neighbours[best].add(left)
        paired.add(left)
        paired.add(best)
        closure_edges += 1
        if closure_edges >= REGION_MAX_CLOSURE_EDGES:
            break

    def angle_around(center: int, other: int) -> float:
        cx, cy = registry.points[center]
        ox, oy = registry.points[other]
        return math.atan2(oy - cy, ox - cx)

    ordered_neighbours = {
        key: sorted(members, key=lambda other: (angle_around(key, other), other))
        for key, members in neighbours.items()
    }

    visited: set[tuple[int, int]] = set()
    seen_faces: set[frozenset[int]] = set()
    outlines: list[list[Point]] = []
    for edge in sorted(edges, key=lambda item: tuple(sorted(item))):
        left, right = tuple(sorted(edge))
        for first_step in ((left, right), (right, left)):
            if first_step in visited:
                continue
            face_keys: list[int] = []
            current = first_step
            closed = False
            while True:
                if current in visited or len(face_keys) > REGION_MAX_FACE_EDGES:
                    break
                visited.add(current)
                face_keys.append(current[0])
                incoming = current[0]
                pivot = current[1]
                candidates = ordered_neighbours.get(pivot, [])
                if not candidates:
                    break
                positions = {member: index for index, member in enumerate(candidates)}
                if incoming not in positions:
                    break
                nxt = candidates[(positions[incoming] - 1) % len(candidates)]
                current = (pivot, nxt)
                if current == first_step:
                    closed = True
                    break
            if not closed or len(face_keys) < 3 or len(face_keys) > REGION_MAX_FACE_EDGES:
                continue
            face_signature = frozenset(face_keys)
            if face_signature in seen_faces:
                continue
            points = [registry.points[key] for key in face_keys]
            points = _drop_collinear(points)
            if len(points) < 3:
                continue
            if abs(_polygon_signed_area(points)) <= quantum * quantum * 4.0:
                continue
            seen_faces.add(face_signature)
            outlines.append(points)
            if len(outlines) >= REGION_MAX_FACES:
                return outlines
    return outlines


def region_assembly_evidence(segment_count: int, outline_count: int) -> dict[str, Any]:
    return {
        "methodVersion": REGION_ASSEMBLY_METHOD_VERSION,
        "segmentsConsidered": segment_count,
        "assembledRegionCount": outline_count,
        "maximumSegments": REGION_MAX_SEGMENTS,
        "maximumFaces": REGION_MAX_FACES,
        "vertexQuantumFactor": REGION_VERTEX_QUANTUM_FACTOR,
    }
