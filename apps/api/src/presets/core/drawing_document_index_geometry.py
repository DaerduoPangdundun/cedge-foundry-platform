"""Pure, bounded PDF geometry helpers for the pinned native evidence index.

Extraction points are unrotated MuPDF points. The captured original rotation
matrix is applied once, then y is flipped to the shared viewer's page frame.
"""
from __future__ import annotations

import math

PRECISION = 6
MAX_COORDINATE = 1_000_000


class GeometryError(ValueError):
    pass


def number(value):
    if isinstance(value, bool):
        raise GeometryError("A PDF geometry number is invalid.")
    try:
        result = float(value)
    except (TypeError, ValueError, OverflowError):
        raise GeometryError("A PDF geometry number is invalid.") from None
    if not math.isfinite(result) or abs(result) > MAX_COORDINATE:
        raise GeometryError("The PDF geometry coordinate range exceeds the supported limit.")
    result = round(result, PRECISION)
    return 0.0 if result == 0 else result


def bounds_union(bounds):
    values = list(bounds)
    if not values:
        raise GeometryError("PDF geometry bounds are empty.")
    return [min(value[0] for value in values), min(value[1] for value in values),
            max(value[2] for value in values), max(value[3] for value in values)]


def point_bounds(points):
    values = list(points)
    if not values:
        raise GeometryError("A PDF geometry shape has no points.")
    return [number(min(point[0] for point in values)), number(min(point[1] for point in values)),
            number(max(point[0] for point in values)), number(max(point[1] for point in values))]


def _cubic_value(points, axis, t):
    s = 1.0 - t
    return s * s * s * points[0][axis] + 3 * s * s * t * points[1][axis] \
        + 3 * s * t * t * points[2][axis] + t * t * t * points[3][axis]


def cubic_bounds(points):
    if len(points) != 4:
        raise GeometryError("A PDF cubic requires four control points.")
    candidates = [points[0], points[3]]
    for axis in (0, 1):
        p0, p1, p2, p3 = (float(point[axis]) for point in points)
        a = 3 * (-p0 + 3 * p1 - 3 * p2 + p3)
        b = 2 * (3 * p0 - 6 * p1 + 3 * p2)
        c = -3 * p0 + 3 * p1
        roots = []
        scale = max(1.0, abs(a), abs(b), abs(c))
        if abs(a) <= 1e-12 * scale:
            if abs(b) > 1e-12 * scale:
                roots.append(-c / b)
        else:
            discriminant = b * b - 4 * a * c
            if discriminant >= 0:
                square = math.sqrt(discriminant)
                # Avoid subtracting nearly equal values for one quadratic root.
                q = -0.5 * (b + math.copysign(square, b))
                if q == 0:
                    roots.append(-b / (2 * a))
                else:
                    roots.extend((q / a, c / q))
        for t in roots:
            if 0 < t < 1:
                candidates.append([_cubic_value(points, 0, t), _cubic_value(points, 1, t)])
    return point_bounds(candidates)


def shape_bounds(shape, points):
    return cubic_bounds(points) if shape == "bezier" else point_bounds(points)


class PageCoordinates:
    def __init__(self, rotation_matrix, width, height):
        self.matrix = tuple(number(value) for value in rotation_matrix)
        if len(self.matrix) != 6:
            raise GeometryError("The PDF rotation matrix is invalid.")
        self.width, self.height = number(width), number(height)
        if self.width <= 0 or self.height <= 0 or self.width * self.height > 1_000_000_000:
            raise GeometryError("The PDF page dimensions exceed the supported limit.")

    def xy(self, point):
        x, y = number(point[0]), number(point[1])
        a, b, c, d, e, f = self.matrix
        return [number(a * x + c * y + e), number(self.height - (b * x + d * y + f))]

    def direction(self, direction):
        x, y = number(direction[0]), number(direction[1])
        a, b, c, d, _, _ = self.matrix
        return [number(a * x + c * y), number(-(b * x + d * y))]

    def bounds(self, rectangle):
        if len(rectangle) != 4:
            raise GeometryError("The PDF rectangle is invalid.")
        x0, y0, x1, y1 = (number(value) for value in rectangle)
        return point_bounds(self.xy(point) for point in ((x0, y0), (x1, y0), (x1, y1), (x0, y1)))

    def image_transform(self, matrix):
        if len(matrix) != 6:
            raise GeometryError("The PDF image transformation matrix is invalid.")
        a, b, c, d, e, f = (number(value) for value in matrix)
        p, q, r, s, t, u = self.matrix
        return [number(p * a + r * b), number(-(q * a + s * b)),
                number(p * c + r * d), number(-(q * c + s * d)),
                number(p * e + r * f + t), number(self.height - (q * e + s * f + u))]

    def path_item(self, item, fitz):
        kind = item[0]
        if kind == "l" and len(item) >= 3:
            shape, points = "line", [self.xy(item[1]), self.xy(item[2])]
        elif kind == "c" and len(item) >= 5:
            shape, points = "bezier", [self.xy(point) for point in item[1:5]]
        elif kind == "re" and len(item) >= 2:
            rect = fitz.Rect(item[1]).normalize()
            shape, points = "rectangle", [self.xy(rect.tl), self.xy(rect.tr), self.xy(rect.br), self.xy(rect.bl)]
        elif kind == "qu" and len(item) >= 2:
            quad = fitz.Quad(item[1])
            shape, points = "quadrilateral", [self.xy(quad.ul), self.xy(quad.ur), self.xy(quad.lr), self.xy(quad.ll)]
        else:
            return None
        return shape, points, shape_bounds(shape, points)
