from __future__ import annotations

import hashlib
import re
from typing import Any

from cad.core.cad_common import canonical_json, finite_number, normalize_string

TITLE_BLOCK_METHOD_VERSION = "extents-corner-text-classification-v1"
TITLE_BLOCK_REGION_WIDTH_RATIO = 0.38
TITLE_BLOCK_REGION_HEIGHT_RATIO = 0.30
MAX_SAMPLE_TEXTS = 12

_SCALE_PATTERN = re.compile(r"1\s*[:：]\s*(\d+(?:\.\d+)?)")
_DATE_PATTERN = re.compile(r"(20\d{2})\s*[年.\-/]\s*(\d{1,2})\s*[月.\-/]\s*(\d{1,2})")
_NUMBER_TAG_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9\-_/.]{4,28}$")
_NAME_KEYWORDS = (
    "平面图", "立面图", "剖面图", "大样图", "详图", "系统图", "原理图",
    "布置图", "施工图", "深化图", "轴测图", "示意图", "总图", "管线图",
)


def _extent_point(value: Any) -> tuple[float, float] | None:
    if isinstance(value, (list, tuple)) and len(value) >= 2:
        x, y = finite_number(value[0]), finite_number(value[1])
        if x is not None and y is not None and abs(x) < 1e11 and abs(y) < 1e11:
            return x, y
    return None


def detect_title_block(
    sheet_bounds: tuple[float, float, float, float] | None,
    text_rows: list[dict[str, Any]],
    source_sha256: str,
    drawing_id: str,
) -> dict[str, Any] | None:
    """Extract title-block metadata from the bottom-right corner of the sheet bounds.

    ``sheet_bounds`` is ``(min_x, min_y, max_x, max_y)`` computed from actual
    content geometry; header ``$EXTMIN``/``$EXTMAX`` are unreliable because many
    writers emit stale values or the ±1e20 empty-extents sentinel.
    """
    if sheet_bounds is None:
        return None
    min_x, min_y, max_x, max_y = sheet_bounds
    width = max_x - min_x
    height = max_y - min_y
    if width <= 0.0 or height <= 0.0:
        return None
    epsilon = max(width, height) * 1e-6
    region_min_x = min_x + width * (1.0 - TITLE_BLOCK_REGION_WIDTH_RATIO)
    region_max_x = max_x + epsilon
    region_min_y = min_y - epsilon
    region_max_y = min_y + height * TITLE_BLOCK_REGION_HEIGHT_RATIO
    region_texts: list[dict[str, Any]] = []
    for row in text_rows:
        x = finite_number(row.get("insertX"))
        y = finite_number(row.get("insertY"))
        label = normalize_string(str(row.get("plainText") or ""))
        if x is None or y is None or not label:
            continue
        if region_min_x <= x <= region_max_x and region_min_y <= y <= region_max_y:
            region_texts.append({
                "text": label[:200],
                "height": finite_number(row.get("height")) or 0.0,
                "x": x,
                "y": y,
            })
    # Some CAD exports omit the sheet border and reset header extents to the
    # empty-extents sentinel.  In that case content bounds make a real vertical
    # title block look too tall for the nominal bottom 30% region.  If the
    # bottom-right sample cannot even supply the usual name/number/scale fields,
    # retain the conservative right-edge constraint but admit its full height.
    if len(region_texts) < 3:
        region_max_y = max_y + epsilon
        region_texts = []
        for row in text_rows:
            x = finite_number(row.get("insertX"))
            y = finite_number(row.get("insertY"))
            label = normalize_string(str(row.get("plainText") or ""))
            if x is None or y is None or not label:
                continue
            if region_min_x <= x <= region_max_x and region_min_y <= y <= region_max_y:
                region_texts.append({
                    "text": label[:200],
                    "height": finite_number(row.get("height")) or 0.0,
                    "x": x,
                    "y": y,
                })
    if not region_texts:
        return None

    scale_text = ""
    scale_denominator: float | None = None
    date_text = ""
    drawing_number = ""
    drawing_name = ""
    project_name = ""

    for item in region_texts:
        value = item["text"]
        if not scale_text:
            match = _SCALE_PATTERN.search(value)
            if match:
                scale_text = match.group(0).replace(" ", "")
                try:
                    scale_denominator = float(match.group(1))
                except ValueError:
                    scale_denominator = None
        if not date_text:
            date_match = _DATE_PATTERN.search(value)
            if date_match:
                date_text = date_match.group(0)

    reserved = {scale_text, date_text}
    number_candidates: list[tuple[int, int, str]] = []
    name_candidates: list[tuple[float, float, str]] = []
    project_candidates: list[tuple[float, str]] = []
    for item in region_texts:
        value = item["text"]
        if value in reserved or not value:
            continue
        cleaned = _SCALE_PATTERN.sub("", value).strip()
        cleaned = _DATE_PATTERN.sub("", cleaned).strip()
        if not cleaned or cleaned in reserved:
            continue
        has_cjk = any("\u4e00" <= char <= "\u9fff" for char in cleaned)
        if not drawing_number and not has_cjk:
            digits = sum(char.isdigit() for char in cleaned)
            separators = cleaned.count("-") + cleaned.count("_") + cleaned.count("/")
            if digits >= 2 and separators >= 1 and _NUMBER_TAG_PATTERN.match(cleaned):
                number_candidates.append((separators, -len(cleaned), cleaned))
                continue
        if has_cjk:
            keyword_bonus = 3.0 if any(keyword in cleaned for keyword in _NAME_KEYWORDS) else 0.0
            contains_tu = 1.0 if "图" in cleaned else 0.0
            score = keyword_bonus * 10.0 + item["height"] * 2.0 + min(len(cleaned), 30) * 0.1 + contains_tu
            name_candidates.append((score, item["height"], cleaned))
            project_candidates.append((-len(cleaned), cleaned))

    if number_candidates:
        number_candidates.sort(key=lambda entry: (-entry[0], -entry[1], entry[2]))
        drawing_number = number_candidates[0][2]
    if name_candidates:
        name_candidates.sort(key=lambda entry: (-entry[0], entry[2]))
        drawing_name = name_candidates[0][2]
        project_candidates = [entry for entry in project_candidates if entry[1] != drawing_name]
    if project_candidates:
        project_candidates.sort(key=lambda entry: (-entry[0], entry[1]))
        longest = project_candidates[0][1]
        if len(longest) >= 4:
            project_name = longest

    classified_count = sum(1 for value in (drawing_name, drawing_number, scale_text, date_text, project_name) if value)
    if classified_count < 2:
        return None
    samples = sorted(region_texts, key=lambda item: (-item["height"], item["text"]))[:MAX_SAMPLE_TEXTS]
    return {
        "titleId": "cad-title:" + hashlib.sha256(f"{source_sha256}:title-block".encode("utf-8")).hexdigest()[:32],
        "drawingId": drawing_id,
        "regionMinX": region_min_x,
        "regionMinY": region_min_y,
        "regionMaxX": region_max_x,
        "regionMaxY": region_max_y,
        "regionTextCount": len(region_texts),
        "drawingName": drawing_name,
        "projectName": project_name,
        "drawingNumber": drawing_number,
        "scaleText": scale_text,
        "scaleDenominator": scale_denominator,
        "dateText": date_text,
        "classifiedFieldCount": classified_count,
        "sampleTextsJson": canonical_json([
            {"text": item["text"], "height": item["height"], "x": item["x"], "y": item["y"]}
            for item in samples
        ]),
        "methodVersion": TITLE_BLOCK_METHOD_VERSION,
    }
