from __future__ import annotations

import re
from collections import Counter
from collections.abc import Mapping
from typing import Any

LAYER_ROLE_METHOD_VERSION = "bilingual-professional-conventions-v3"

_ROLE_RULES: tuple[tuple[str, frozenset[str], tuple[str, ...]], ...] = (
    ("system", frozenset({"0", "defpoints", "defpoint"}), ()),
    ("title_block", frozenset({"title", "titles", "titleblock", "titleblocks", "frame"}), ("图框", "图签", "会签")),
    ("axis_grid", frozenset({"axis", "axes", "grid", "grids", "cl", "centerline"}), ("轴线", "轴网", "定位线")),
    ("fire_protection", frozenset({"fire", "firesprinkler", "sprinkler", "alarm", "smoke", "smok"}), ("消防", "喷淋", "烟感", "报警")),
    ("plumbing", frozenset({"plumb", "plumbing", "sanitary", "water", "sewer", "drain", "drainage", "supply", "pipe", "pipes", "vpipe", "vent", "lavatory", "lvtry", "flange"}), ("给排水", "给水", "排水", "中水", "污水", "雨水", "废水", "通气", "洁具")),
    ("hvac", frozenset({"hvac", "mech", "mechanical", "duct", "ducts", "air", "ventilation"}), ("暖通", "空调", "通风", "风管", "排烟", "多联机")),
    ("electrical", frozenset({"elec", "electrical", "electric", "power", "lighting", "light", "socket", "sockets", "cable", "cables", "tray", "trays", "wire", "wiring"}), ("电气", "照明", "插座", "弱电", "强电", "桥架", "配线", "电缆")),
    ("structure", frozenset({"struct", "structure", "structural", "concrete", "rebar", "column", "columns", "beam", "beams", "slab", "slabupbar", "foundation", "footing", "stair", "stairs"}), ("结构", "柱", "梁", "板", "基础", "钢筋", "楼梯")),
    ("wall", frozenset({"wall", "walls", "curtwall", "curtainwall", "partition", "partitions", "curtain"}), ("墙", "剪力墙", "隔断", "幕墙")),
    ("door_window", frozenset({"door", "doors", "window", "windows", "opening", "openings"}), ("门窗", "门联窗", "洞口", "门", "窗")),
    ("furniture", frozenset({"furniture", "casework", "joinery", "millwork"}), ("家具", "布置", "活动家具")),
    ("equipment", frozenset({"equip", "equipment", "eqpm", "device", "devices", "fixture", "fixtures", "elevator", "lift", "evtr"}), ("设备", "器具", "设施", "电梯")),
    ("room_space", frozenset({"room", "rooms", "space", "spaces", "zone", "zones", "area", "areas", "latrine", "toilet", "wc"}), ("房间", "空间", "分区", "功能区")),
    ("dimension", frozenset({"dim", "dims", "dimension", "dimensions", "dimscale"}), ("标注", "尺寸")),
    ("text_annotation", frozenset({"text", "texts", "note", "notes", "anno", "annotation", "annotations", "legend", "lead", "leader", "prompt", "iden"}), ("文字", "文本", "注释", "说明", "注记", "图例")),
    ("hatch_pattern", frozenset({"hatch", "hatches", "hatching", "pattern", "patterns"}), ("填充", "图案", "材质")),
    ("viewport_layout", frozenset({"viewport", "viewports", "layout", "layouts", "paperspace"}), ("视口", "布局")),
)


def classify_layer_role(name: str) -> str:
    """Classify a CAD layer name into a bilingual engineering role."""
    normalized = re.sub(r"\s+", "", str(name or "")).casefold()
    if not normalized:
        return "unknown"
    tokens = {token for token in re.split(r"[^a-z0-9\u4e00-\u9fff]+", normalized) if token}
    for role, ascii_tokens, cjk_patterns in _ROLE_RULES:
        for token in ascii_tokens:
            if token in tokens:
                return role
        for pattern in cjk_patterns:
            if pattern in normalized:
                return role
    return "unknown"


def summarize_layer_roles(names: list[str]) -> list[dict[str, Any]]:
    counts: dict[str, int] = {}
    for name in names:
        role = classify_layer_role(name)
        counts[role] = counts.get(role, 0) + 1
    ordered_roles = [role for role, _ascii, _cjk in _ROLE_RULES]
    ranked = sorted(counts.items(), key=lambda item: (
        -item[1],
        ordered_roles.index(item[0]) if item[0] in ordered_roles else len(ordered_roles),
        item[0],
    ))
    return [{"role": role, "layerCount": count} for role, count in ranked]


def summarize_layer_role_entities(
    layer_entity_counts: Mapping[str, int],
) -> list[dict[str, Any]]:
    counts: Counter[str] = Counter()
    for name, entity_count in layer_entity_counts.items():
        counts[classify_layer_role(name)] += int(entity_count)
    return [
        {"role": role, "entityCount": count}
        for role, count in sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    ]
