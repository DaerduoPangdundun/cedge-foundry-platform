from __future__ import annotations

import math
from typing import TypeAlias


LinearTransform: TypeAlias = tuple[float, float, float, float]
IDENTITY_TRANSFORM: LinearTransform = (1.0, 0.0, 0.0, 1.0)


def scale_rotation_transform(
    scale_x: float,
    scale_y: float,
    rotation_degrees: float,
) -> LinearTransform:
    angle = math.radians(rotation_degrees)
    cosine, sine = math.cos(angle), math.sin(angle)
    return (
        cosine * scale_x,
        -sine * scale_y,
        sine * scale_x,
        cosine * scale_y,
    )


def compose_transforms(
    parent: LinearTransform,
    child: LinearTransform,
) -> LinearTransform:
    pa, pb, pc, pd = parent
    ca, cb, cc, cd = child
    return (
        pa * ca + pb * cc,
        pa * cb + pb * cd,
        pc * ca + pd * cc,
        pc * cb + pd * cd,
    )


def transform_vector(
    transform: LinearTransform,
    x: float,
    y: float,
) -> tuple[float, float]:
    a, b, c, d = transform
    return a * x + b * y, c * x + d * y


def transform_determinant(transform: LinearTransform) -> float:
    a, b, c, d = transform
    return a * d - b * c


def conformal_scale(transform: LinearTransform) -> float | None:
    a, b, c, d = transform
    first_squared = a * a + c * c
    second_squared = b * b + d * d
    dot = a * b + c * d
    tolerance = max(first_squared, second_squared, 1.0) * 1e-9
    if abs(dot) > tolerance or abs(first_squared - second_squared) > tolerance:
        return None
    return math.sqrt(max(0.0, (first_squared + second_squared) / 2.0))


def transform_json(transform: LinearTransform) -> list[list[float]]:
    a, b, c, d = transform
    return [[a, b], [c, d]]
