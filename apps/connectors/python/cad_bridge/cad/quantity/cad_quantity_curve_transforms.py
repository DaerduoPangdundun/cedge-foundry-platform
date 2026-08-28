from __future__ import annotations

import math

from cad.quantity.cad_quantity_affine import LinearTransform, transform_vector


AFFINE_ARC_INTEGRATION_STEPS = 256


def integrated_affine_arc_length(
    radius: float,
    transform: LinearTransform,
    start_degrees: float,
    sweep_degrees: float,
) -> float:
    sweep_radians = math.radians(abs(sweep_degrees))
    if radius <= 0.0 or sweep_radians <= 1e-15:
        return 0.0
    steps = max(
        16,
        math.ceil(AFFINE_ARC_INTEGRATION_STEPS * sweep_radians / (2.0 * math.pi)),
    )
    if steps % 2:
        steps += 1
    start = math.radians(start_degrees)
    step = sweep_radians / steps

    def speed(offset: float) -> float:
        angle = start + offset
        x, y = transform_vector(
            transform,
            -radius * math.sin(angle),
            radius * math.cos(angle),
        )
        return math.hypot(x, y)

    total = speed(0.0) + speed(sweep_radians)
    for index in range(1, steps):
        total += (4.0 if index % 2 else 2.0) * speed(index * step)
    return total * step / 3.0
