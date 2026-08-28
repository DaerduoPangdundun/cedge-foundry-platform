from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from typing import Any, Callable

from cad.core.cad_common import canonical_json, normalize_string

ANNOTATION_SPEC_METHOD_VERSION = "typed-spec-regex-v2"
MAX_SPECS_PER_TEXT = 8
MAX_RAW_TEXT_CHARS = 300

_NUMBER = r"\d+(?:\.\d+)?"
_INTEGER = r"\d+"
_TOKEN_START = r"(?<![A-Za-z0-9_])"
_TOKEN_END = r"(?![A-Za-z0-9_.])"


@dataclass(frozen=True)
class SpecRule:
    kind: str
    pattern: re.Pattern[str]
    unit: str
    primary_group: int = 1
    secondary_group: int | None = None
    unit_resolver: Callable[[re.Match[str]], str] | None = None


@dataclass(frozen=True)
class SpecMatch:
    kind: str
    primary: float
    secondary: float | None
    unit: str
    start: int
    end: int
    matched_text: str


def _flow_unit(match: re.Match[str]) -> str:
    token = (match.group(2) or "").casefold().replace("³", "3")
    return "L/s" if token == "l/s" else "m3/h" if token == "m3/h" else ""


_SPEC_RULES: tuple[SpecRule, ...] = (
    SpecRule(
        "diameter_nominal",
        re.compile(rf"{_TOKEN_START}DN\s*({_INTEGER})\s*(?:mm\b)?{_TOKEN_END}", re.IGNORECASE),
        "mm",
    ),
    SpecRule(
        "diameter_external",
        re.compile(rf"{_TOKEN_START}DE\s*[-:=：]?\s*({_NUMBER})\s*(?:mm\b)?{_TOKEN_END}", re.IGNORECASE),
        "mm",
    ),
    SpecRule(
        "diameter_symbol",
        re.compile(rf"[ΦφØø⌀Фф]\s*({_NUMBER})\s*(?:mm\b)?{_TOKEN_END}"),
        "mm",
    ),
    SpecRule(
        "pressure_rating",
        re.compile(rf"{_TOKEN_START}PN\s*({_NUMBER}){_TOKEN_END}", re.IGNORECASE),
        "bar",
    ),
    SpecRule(
        "flow_rate",
        re.compile(rf"{_TOKEN_START}Q\s*[=＝:：]\s*({_NUMBER})\s*(m3/h|m³/h|L/s){_TOKEN_END}", re.IGNORECASE),
        "",
        secondary_group=2,
        unit_resolver=_flow_unit,
    ),
    SpecRule(
        "section_size",
        re.compile(rf"(?<![\d.])({_INTEGER})\s*[×xX✕*]\s*({_INTEGER})(?![\d.])"),
        "mm",
        secondary_group=2,
    ),
    SpecRule(
        "length_tag",
        re.compile(rf"{_TOKEN_START}(?:L|长度)\s*[=＝:：]\s*({_NUMBER})\s*(?:mm\b)?{_TOKEN_END}", re.IGNORECASE),
        "mm",
    ),
    SpecRule(
        "door_window_tag",
        re.compile(rf"{_TOKEN_START}(?:GJM|MC|FM|LM|M|C)\s*[-－]?\s*({_INTEGER}){_TOKEN_END}", re.IGNORECASE),
        "",
    ),
)


def _positive_finite_number(value: str) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not 0.0 < number < 1e9:
        return None
    return round(number, 6)


def _extract_spec_matches(raw_text: str) -> list[SpecMatch]:
    text = normalize_string(str(raw_text or ""))
    if not text:
        return []

    matches: list[SpecMatch] = []
    for rule in _SPEC_RULES:
        for match in rule.pattern.finditer(text):
            primary = _positive_finite_number(match.group(rule.primary_group))
            if primary is None:
                continue
            secondary: float | None = None
            if rule.secondary_group is not None and rule.kind != "flow_rate":
                secondary = _positive_finite_number(match.group(rule.secondary_group))
                if secondary is None:
                    continue
            unit = rule.unit_resolver(match) if rule.unit_resolver else rule.unit
            if rule.unit_resolver and not unit:
                continue
            matches.append(
                SpecMatch(
                    kind=rule.kind,
                    primary=primary,
                    secondary=secondary,
                    unit=unit,
                    start=match.start(),
                    end=match.end(),
                    matched_text=match.group(0).strip(),
                )
            )

    matches.sort(key=lambda item: (item.start, item.end, item.kind))
    return matches[:MAX_SPECS_PER_TEXT]


def extract_spec_literals(raw_text: str) -> list[tuple[str, float, float | None, str]]:
    """Extract bounded, typed engineering literals in their source-text order."""
    return [(item.kind, item.primary, item.secondary, item.unit) for item in _extract_spec_matches(raw_text)]


def annotation_spec_rows(
    text_rows: list[dict[str, Any]],
    source_sha256: str,
    drawing_id: str,
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for text_row in text_rows:
        raw = normalize_string(str(text_row.get("plainText") or ""))
        entity_id = str(text_row.get("entityId") or "")
        if not raw or not entity_id:
            continue
        handle = str(text_row.get("handle") or "")
        layer = str(text_row.get("layer") or "0")
        container = str(text_row.get("containerName") or "")
        for index, spec in enumerate(_extract_spec_matches(raw[:MAX_RAW_TEXT_CHARS])):
            spec_id = "cad-spec:" + hashlib.sha256(
                f"{source_sha256}:{entity_id}:{spec.kind}:{index}".encode("utf-8")
            ).hexdigest()[:32]
            evidence = {
                "sourceDrawingSha256": source_sha256,
                "textEntityId": entity_id,
                "textHandle": handle,
                "rawText": raw[:MAX_RAW_TEXT_CHARS],
                "matchedText": spec.matched_text,
                "matchStart": spec.start,
                "matchEnd": spec.end,
                "matchIndex": index,
                "methodVersion": ANNOTATION_SPEC_METHOD_VERSION,
            }
            rows.append({
                "specId": spec_id,
                "drawingId": drawing_id,
                "sourceEntityId": entity_id,
                "sourceHandle": handle,
                "layer": layer,
                "containerName": container,
                "rawText": raw[:MAX_RAW_TEXT_CHARS],
                "specKind": spec.kind,
                "valuePrimary": spec.primary,
                "valueSecondary": spec.secondary,
                "unit": spec.unit,
                "methodVersion": ANNOTATION_SPEC_METHOD_VERSION,
                "evidenceJson": canonical_json(evidence),
            })
    rows.sort(key=lambda row: (row["sourceEntityId"], row["specKind"], row["specId"]))
    return rows
