from __future__ import annotations

import re

TEXT_ROLE_METHOD_VERSION = "bilingual-text-role-v1"

_ELEVATION_PATTERN = re.compile(r"^[±+\-]?(\d{1,3}\.\d{2,3})$")
_ELEVATION_WITH_LABEL = re.compile(r"[±+\-](\d{1,3}\.\d{2,3})|标高\s*[=:：]?\s*([+-]?\d{1,3}\.\d{2,3})")
_CIRCLED_DIGITS = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"
_AXIS_LABEL_PATTERN = re.compile(rf"^[{_CIRCLED_DIGITS}]$|^[A-Za-z]$|^\d$|^(\d{{1,2}}/[A-Za-z])$|^([A-Za-z]/\d{{1,2}})$")
_ROOM_KEYWORDS = (
    "卧室", "客厅", "餐厅", "厨房", "卫生间", "卫浴", "阳台", "书房", "储藏", "衣帽",
    "客厅", "起居", "过道", "走道", "走廊", "门厅", "玄关", "楼梯间", "电梯厅", "前室",
    "管井", "大堂", "机房", "车库", "车位", "会议室", "办公室", "值班", "库房", "泵房",
    "配电", "风机", "空调", "新风机", "消防栓", "值班室",
)
_EQUIPMENT_TAG_PATTERN = re.compile(r"^[A-Za-z]{1,5}[-－]?\d{1,4}$")
_DOOR_WINDOW_PREFIXES = ("M", "C", "MC", "FM", "LM", "GJM")


def classify_text_role(plain_text: str) -> tuple[str, float | None]:
    """Classify an annotation text into a semantic role.

    Returns ``(role, elevation_meters)`` where the payload is only set for
    ``elevation_mark``. Roles feed downstream priors such as space labelling
    and quantity linkage.
    """
    value = re.sub(r"\s+", "", str(plain_text or ""))
    if not value:
        return "empty", None
    elevation_match = _ELEVATION_PATTERN.match(value)
    if elevation_match is not None:
        try:
            return "elevation_mark", float(elevation_match.group(1))
        except ValueError:
            return "elevation_mark", None
    if "标高" in value:
        labeled = _ELEVATION_WITH_LABEL.search(value)
        if labeled is not None:
            raw = labeled.group(1) or labeled.group(2)
            try:
                return "elevation_mark", abs(float(raw)) if value.startswith(("+", "+")) else float(raw)
            except (ValueError, TypeError):
                return "elevation_mark", None
    if _AXIS_LABEL_PATTERN.match(value) is not None:
        return "axis_label", None
    if any(keyword in value for keyword in _ROOM_KEYWORDS) and len(value) <= 16:
        return "room_label", None
    if _EQUIPMENT_TAG_PATTERN.match(value) is not None:
        prefix = re.split(r"[-－\d]", value, maxsplit=1)[0].upper()
        if prefix not in _DOOR_WINDOW_PREFIXES:
            return "equipment_tag", None
        return "door_window_tag", None
    if re.match(r"^[\d.]+[×xX✕][\d.]+$", value) is not None:
        return "size_label", None
    cjk_chars = sum(1 for char in value if "\u4e00" <= char <= "\u9fff")
    if cjk_chars >= 8 or ("。" in value or "；" in value or ";" in value and cjk_chars >= 4):
        return "note_text", None
    if cjk_chars > 0:
        return "cjk_label", None
    return "other", None
