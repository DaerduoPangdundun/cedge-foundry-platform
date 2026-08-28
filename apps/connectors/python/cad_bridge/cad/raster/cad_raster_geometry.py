from __future__ import annotations

import math
from typing import Any

from cad.core.cad_common import finite_number


def image_definition(entity: Any) -> Any | None:
    direct = getattr(entity, "image_def", None)
    if direct is not None:
        return direct
    handle = str(getattr(entity.dxf, "image_def_handle", "") or "")
    entitydb = getattr(getattr(entity, "doc", None), "entitydb", None)
    return entitydb.get(handle) if entitydb is not None and handle else None


def image_pixel_size(entity: Any, definition: Any | None) -> tuple[float | None, float | None]:
    value = (
        getattr(getattr(definition, "dxf", None), "image_size", None)
        if definition is not None
        else None
    )
    if value is None:
        value = getattr(entity.dxf, "image_size", None)
    return _xy(value)


def image_unit_size(
    entity: Any,
    pixel_width: float | None,
    pixel_height: float | None,
) -> tuple[float | None, float | None]:
    u_x, u_y = _xy(getattr(entity.dxf, "u_pixel", None))
    v_x, v_y = _xy(getattr(entity.dxf, "v_pixel", None))
    width = (
        math.hypot(u_x, u_y) * pixel_width
        if u_x is not None and u_y is not None and pixel_width is not None
        else None
    )
    height = (
        math.hypot(v_x, v_y) * pixel_height
        if v_x is not None and v_y is not None and pixel_height is not None
        else None
    )
    return width, height


def _xy(value: Any) -> tuple[float | None, float | None]:
    try:
        return finite_number(value[0]), finite_number(value[1])
    except (IndexError, KeyError, TypeError):
        return None, None
