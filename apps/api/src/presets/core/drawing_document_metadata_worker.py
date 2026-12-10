"""Bounded source-bound PDF metadata sidecar; no geometry, paint or source writes.

stdin: <=8 KiB JSON header + raw PDF bytes. stdout: one <=256 KiB JSON line.
The old native index worker/profile/IDs and preview worker remain independent.
Only pinned PyMuPDF 1.27.2.3 is accepted; private native APIs below are that
version's bounded equivalents of annot_xrefs/get_ocgs/layer_ui_configs.
"""
from __future__ import annotations

from collections import Counter
import hashlib
import hmac
import json
import math
from pathlib import Path
import re
import sys
import time

SCHEMA = "drawing-document-metadata.v1"
PINNED_PARSER = "1.27.2.3"
MAX_INPUT = 32 * 1024 * 1024
MAX_HEADER = 8192
MAX_OUTPUT = 256 * 1024
MAX_PAGES = 500
MAX_PAGE_WINDOW = 50
MAX_GROUPS = 128
MAX_UI_ENTRIES = 256
MAX_CONFIG_REFS = 512
MAX_ANNOT_SCAN = 4096
MAX_ANNOT_ENTRIES = 32
MAX_ANNOT_TYPES = 32
MAX_NAME_BYTES = 256
DEADLINE_SECONDS = 15


class MetadataError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code, self.public_message = code, message


def reject(code, message):
    raise MetadataError(code, message)


def encoded(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")


def sha(value):
    return hashlib.sha256(value).hexdigest()


def bounded_text(value, maximum=MAX_NAME_BYTES):
    if not isinstance(value, str):
        return "", False
    raw = value.encode("utf-8", errors="replace")
    return raw[:maximum].decode("utf-8", errors="ignore"), len(raw) > maximum


def number(value):
    value = float(value)
    if not math.isfinite(value) or abs(value) > 1_000_000:
        reject("invalid_page_frame", "The PDF metadata page frame is outside its fixed numeric bounds.")
    return round(value, 6)


def validate_request(value):
    allowed = {"operation", "sourceSha256", "pageNumber", "pageStart", "pageLimit", "runtimeMemoryLimitMiB"}
    if not isinstance(value, dict) or set(value) - allowed or value.get("operation") != "metadata":
        reject("invalid_request", "The fixed PDF metadata request is invalid.")
    source = value.get("sourceSha256")
    if not isinstance(source, str) or re.fullmatch(r"[a-f0-9]{64}", source) is None:
        reject("invalid_request", "PDF metadata requires the authorized raw source SHA256.")
    if "pageNumber" in value and ("pageStart" in value or "pageLimit" in value):
        reject("invalid_request", "Choose one metadata page or one directory window, not both.")
    start = value.get("pageNumber", value.get("pageStart", 1))
    limit = 1 if "pageNumber" in value else value.get("pageLimit", 1)
    memory = value.get("runtimeMemoryLimitMiB", 192)
    for item, maximum in ((start, MAX_PAGES), (limit, MAX_PAGE_WINDOW)):
        if isinstance(item, bool) or not isinstance(item, int) or not 1 <= item <= maximum:
            reject("invalid_request", "The metadata page selector is invalid.")
    if isinstance(memory, bool) or not isinstance(memory, int) or not 128 <= memory <= 192:
        reject("invalid_request", "The server metadata memory budget is invalid.")
    return {"sourceSha256": source, "start": start, "limit": limit, "memory": memory}


def apply_limits(request):
    try:
        import resource
        maximum = request["memory"] * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (maximum, maximum))
        resource.setrlimit(resource.RLIMIT_CPU, (18, 20))
    except ImportError:
        pass


def linux_address_space_peak_rss():
    """Read the current exec address-space highwater, not pre-exec rusage.

    getrusage resource metrics persist across execve (Linux man-pages).
    A resident Node parent's fork image can therefore contaminate ru_maxrss.
    VmHWM belongs to this Python exec's memory map; polling alone is not a peak.
    Fixed path, bounded read, and no fallback to a lifetime or current RSS value.
    """
    try:
        with Path("/proc/self/status").open("r", encoding="ascii") as stream:
            status = stream.read(16385)
    except (OSError, UnicodeError):
        reject("renderer_unavailable", "The native metadata memory peak cannot be verified safely.")
    if len(status) > 16384:
        reject("renderer_unavailable", "The native metadata memory peak cannot be verified safely.")
    matches = re.findall(r"^VmHWM:\s+([1-9][0-9]*)\s+kB$", status, re.MULTILINE)
    if len(matches) != 1:
        reject("renderer_unavailable", "The native metadata memory peak cannot be verified safely.")
    return int(matches[0])


def resource_usage():
    peak = None
    protection = "bounded-input-output-and-deadline; supervisor-required-for-Windows-memory"
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes

        class Counters(ctypes.Structure):
            _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD),
                ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]
        counters = Counters()
        counters.cb = ctypes.sizeof(counters)
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.GetCurrentProcess.restype = wintypes.HANDLE
        psapi = ctypes.WinDLL("psapi", use_last_error=True)
        psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD]
        if psapi.GetProcessMemoryInfo(kernel.GetCurrentProcess(), ctypes.byref(counters), counters.cb):
            peak = math.ceil(counters.PeakWorkingSetSize / 1024)
    elif sys.platform == "linux":
        peak = linux_address_space_peak_rss()
        protection = "linux-current-exec-vmhwm; posix-address-space-and-cpu; bounded-input-output-and-deadline"
    else:
        try:
            import resource
            peak = int(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
            if sys.platform == "darwin":
                peak = math.ceil(peak / 1024)
            protection = "posix-address-space-and-cpu; bounded-input-output-and-deadline"
        except ImportError:
            pass
    return {"peakRssKiB": peak, "cpuSeconds": round(time.process_time(), 6), "protection": protection}


def effective_state(xref, name, groups, config, ui, complete):
    """Raw get_ocgs.on is deliberately absent from this state resolver."""
    if not complete or xref < 1:
        return None, "incomplete-or-direct-group"
    on, off = config.get("on", []), config.get("off", [])
    if xref in on and xref in off:
        return None, "conflicting-on-off"
    base = config.get("basestate", "ON")
    derived = True if xref in on else False if xref in off else True if base == "ON" else False if base == "OFF" else None
    if sum(group["name"] == name for group in groups) != 1:
        return None, "ambiguous-group-name"
    candidates = [item for item in ui if item["text"] == name and item["type"] in ("checkbox", "radiobox")]
    if len(candidates) != 1 or candidates[0]["on"] not in (0, 1, False, True):
        return None, "unmapped-or-ambiguous-ui-state"
    selected = bool(candidates[0]["on"])
    if derived is not None and selected != derived:
        return None, "configuration-ui-disagreement"
    return selected, "configuration-and-native-ui" if derived is not None else "native-ui-confirmed-unchanged-base"


def optional_content(document, fitz, check):
    native, m = fitz._as_pdf_document(document), fitz.mupdf
    name = m.pdf_new_name
    root = m.pdf_dict_get(m.pdf_trailer(native), name("Root"))
    properties = m.pdf_dict_get(root, name("OCProperties"))
    objects = m.pdf_dict_get(properties, name("OCGs"))
    group_count = m.pdf_array_len(objects) if m.pdf_is_array(objects) else 0
    if not properties.m_internal:
        return {"status": "not_present", "groupCount": 0, "groups": [], "groupsTruncated": False,
            "configuration": None, "configurationSha256": sha(b"null"), "configurationComplete": True,
            "uiEntryCount": 0, "uiEntriesTruncated": False, "effectiveStatesComplete": True,
            "policy": "actual-document-default-only; no-layer-toggle-or-repaint-claim", "rawOnHintPolicy": "library-hint-only"}
    groups, names_truncated = [], False
    for index in range(min(group_count, MAX_GROUPS)):
        check()
        obj = m.pdf_array_get(objects, index)
        raw_name = m.pdf_to_text_string(m.pdf_dict_get(obj, name("Name")))
        label, truncated = bounded_text(raw_name)
        names_truncated = names_truncated or truncated
        groups.append({"xref": m.pdf_to_num(obj), "name": label, "nameTruncated": truncated, "rawOnHint": None})
    default = m.pdf_dict_get(properties, name("D"))
    config_safe = bool(default.m_internal)
    config_refs = 0
    for key in ("ON", "OFF", "Locked"):
        value = m.pdf_dict_get(default, name(key))
        if m.pdf_is_array(value):
            config_refs += m.pdf_array_len(value)
    radio = m.pdf_dict_get(default, name("RBGroups"))
    if m.pdf_is_array(radio):
        if m.pdf_array_len(radio) > MAX_GROUPS:
            config_safe = False
        for index in range(min(m.pdf_array_len(radio), MAX_GROUPS)):
            config_refs += m.pdf_array_len(m.pdf_array_get(radio, index))
    config_safe = config_safe and config_refs <= MAX_CONFIG_REFS
    configuration = document.get_layer() if config_safe else None
    if configuration is not None and (set(configuration) - {"on", "off", "locked", "rbgroups", "basestate"}
            or configuration.get("basestate", "ON") not in ("ON", "OFF", "Unchanged")):
        config_safe = False
        configuration = None
    ui_count = m.pdf_count_layer_config_ui(native)
    ui = document.layer_ui_configs() if ui_count <= MAX_UI_ENTRIES else []
    ui_safe = ui_count <= MAX_UI_ENTRIES
    for item in ui:
        text, truncated = bounded_text(item.get("text", ""))
        item["text"] = text
        ui_safe = ui_safe and not truncated
    complete = group_count <= MAX_GROUPS and not names_truncated and config_safe and ui_safe and isinstance(configuration, dict)
    # get_ocgs builds lists/dictionaries eagerly. Use it only after all group,
    # intent and text budgets qualify; its on value remains a raw library hint.
    hints_safe = group_count <= MAX_GROUPS and not names_truncated
    for index in range(min(group_count, MAX_GROUPS)):
        intent = m.pdf_dict_get(m.pdf_array_get(objects, index), name("Intent"))
        if m.pdf_is_array(intent) and m.pdf_array_len(intent) > 8:
            hints_safe = False
    hints = document.get_ocgs() if hints_safe else {}
    for group in groups:
        check()
        hint = hints.get(group["xref"], {}).get("on")
        group["rawOnHint"] = hint if isinstance(hint, bool) else None
        state, basis = effective_state(group["xref"], group["name"], groups, configuration or {}, ui, complete)
        group.update({"effectiveDefaultState": "on" if state is True else "off" if state is False else "unknown",
            "effectiveDefaultOn": state, "stateBasis": basis})
    effective_complete = complete and all(group["effectiveDefaultState"] != "unknown" for group in groups)
    return {"status": "qualified" if effective_complete else "partial" if not complete else "unknown",
        "groupCount": group_count, "groups": groups, "groupsTruncated": group_count > len(groups),
        "configuration": configuration,
        "configurationSha256": sha(json.dumps(configuration, sort_keys=True, separators=(",", ":")).encode()) if config_safe else None,
        "configurationComplete": config_safe, "uiEntryCount": ui_count, "uiEntriesTruncated": not ui_safe,
        "effectiveStatesComplete": effective_complete, "policy": "actual-document-default-only; no-layer-toggle-or-repaint-claim",
        "rawOnHintPolicy": "library-hint-only"}


ANNOTATION_CODES = {"Text": 0, "Link": 1, "FreeText": 2, "Line": 3, "Square": 4, "Circle": 5,
    "Polygon": 6, "PolyLine": 7, "Highlight": 8, "Underline": 9, "Squiggly": 10, "StrikeOut": 11,
    "Redact": 12, "Stamp": 13, "Caret": 14, "Ink": 15, "Popup": 16, "FileAttachment": 17,
    "Sound": 18, "Movie": 19, "RichMedia": 20, "Widget": 21, "Screen": 22,
    "PrinterMark": 23, "TrapNet": 24, "Watermark": 25, "3D": 26, "Projection": 27}


def annotations(document, page_index, fitz, check):
    native, m = fitz._as_pdf_document(document), fitz.mupdf
    page = m.pdf_lookup_page_obj(native, page_index)
    objects = m.pdf_dict_get(page, m.pdf_new_name("Annots"))
    if not objects.m_internal or m.pdf_is_null(objects):
        return {"presence": "absent", "count": 0, "scannedCount": 0, "typeCounts": [], "entries": [],
            "entriesTruncated": False, "typesComplete": True, "countIncludesLinksAndWidgets": True,
            "countDefinition": "page-Annots-array-entries; not-distinct-xrefs-or-native-paint-items",
            "nativeGeometryAssignment": "unavailable", "mayAppearAsUnclassifiedNativePaint": True}
    if not m.pdf_is_array(objects):
        return {"presence": "unknown", "count": None, "scannedCount": 0, "typeCounts": [], "entries": [],
            "entriesTruncated": True, "typesComplete": False, "countIncludesLinksAndWidgets": True,
            "countDefinition": "page-Annots-array-entries; not-distinct-xrefs-or-native-paint-items",
            "nativeGeometryAssignment": "unavailable", "mayAppearAsUnclassifiedNativePaint": True}
    count, entries, types = m.pdf_array_len(objects), [], Counter()
    complete = count <= MAX_ANNOT_SCAN
    scanned = min(count, MAX_ANNOT_SCAN)
    for index in range(scanned):
        check()
        item = m.pdf_array_get(objects, index)
        if not m.pdf_is_dict(item):
            return {"presence": "unknown", "count": None, "scannedCount": 0, "typeCounts": [], "entries": [],
                "entriesTruncated": True, "typesComplete": False, "countIncludesLinksAndWidgets": True,
                "countDefinition": "page-Annots-array-entries; not-distinct-xrefs-or-native-paint-items",
                "nativeGeometryAssignment": "unavailable", "mayAppearAsUnclassifiedNativePaint": True}
        subtype, truncated = bounded_text(m.pdf_to_name(m.pdf_dict_get(item, m.pdf_new_name("Subtype"))))
        if not subtype:
            return {"presence": "unknown", "count": None, "scannedCount": 0, "typeCounts": [], "entries": [],
                "entriesTruncated": True, "typesComplete": False, "countIncludesLinksAndWidgets": True,
                "countDefinition": "page-Annots-array-entries; not-distinct-xrefs-or-native-paint-items",
                "nativeGeometryAssignment": "unavailable", "mayAppearAsUnclassifiedNativePaint": True}
        complete = complete and not truncated
        if subtype not in types and len(types) >= MAX_ANNOT_TYPES - 1:
            complete = False
            subtype = "OtherTypesBeyondBudget"
        types[subtype] += 1
        if len(entries) < MAX_ANNOT_ENTRIES:
            entries.append({"xref": m.pdf_to_num(item), "typeName": subtype, "nativeTypeCode": ANNOTATION_CODES.get(subtype)})
    return {"presence": "present" if count else "absent", "count": count, "scannedCount": scanned,
        "typeCounts": [{"typeName": subtype, "nativeTypeCode": ANNOTATION_CODES.get(subtype), "count": amount} for subtype, amount in sorted(types.items())],
        "entries": entries, "entriesTruncated": count > len(entries), "typesComplete": complete,
        "countIncludesLinksAndWidgets": True, "countDefinition": "page-Annots-array-entries; not-distinct-xrefs-or-native-paint-items",
        "nativeGeometryAssignment": "unavailable", "mayAppearAsUnclassifiedNativePaint": True}


def extract(content, request, fitz):
    started = time.monotonic()
    def check():
        if time.monotonic() - started > DEADLINE_SECONDS:
            reject("metadata_timeout", "PDF metadata exceeded its fixed extraction deadline.")
    worker_sha = sha(Path(__file__).read_bytes())
    profile_identity = {"schemaVersion": SCHEMA, "parserVersion": PINNED_PARSER, "workerSha256": worker_sha,
        "annotationStrategy": "bounded-native-Annots-object-array; no-geometry-assignment",
        "optionalContentStrategy": "default-config-and-unique-native-ui; raw-on-hint-only"}
    profile = "pymupdf-metadata:" + PINNED_PARSER + ":" + sha(json.dumps(profile_identity, sort_keys=True, separators=(",", ":")).encode())
    with fitz.open(stream=content, filetype="pdf") as document:
        check()
        count = document.page_count
        if count > MAX_PAGES:
            reject("page_limit_exceeded", "PDF metadata supports at most 500 pages.")
        encrypted, password = bool(document.is_encrypted), bool(document.needs_pass)
        result = {"ok": True, "kind": "drawing_document_metadata", "schemaVersion": SCHEMA,
            "sourceSha256": request["sourceSha256"], "sourceSizeBytes": len(content), "workerSha256": worker_sha,
            "parserVersion": PINNED_PARSER, "metadataProfile": profile,
            "status": "blocked_password" if password else "no_pages" if count == 0 else "ready",
            "document": {"format": "pdf", "pageCount": count, "isRepaired": bool(document.is_repaired),
                "encryption": {"isEncrypted": encrypted, "requiresPassword": password,
                    "authentication": "not_attempted", "passwordInputSupported": False}},
            "pages": [], "pageWindow": {"start": request["start"], "limit": request["limit"], "nextStart": None},
            "quantityEligible": False, "requiresHumanReview": True,
            "nativeIndexIdentityPolicy": "separate-sidecar; native-geometry-ids-profile-unchanged",
            "paintFidelity": "metadata-only; no-annotation-linkage-layer-toggle-or-full-repaint-claim",
            "limitations": ["Annotation appearance may already exist as unclassified native paint; metadata cannot assign native records.",
                "Effective OCG state describes the actual default only; ambiguous or incomplete mappings stay unknown.",
                "Metadata cannot prove engineering meaning, quantities or complete PDF repaint."]}
        if password:
            result["optionalContent"] = {"status": "blocked_password", "groupCount": None, "groups": [], "groupsTruncated": False,
                "configuration": None, "configurationSha256": None, "configurationComplete": False,
                "uiEntryCount": 0, "uiEntriesTruncated": False, "effectiveStatesComplete": False,
                "policy": "actual-document-default-only; no-layer-toggle-or-repaint-claim", "rawOnHintPolicy": "library-hint-only"}
        else:
            result["optionalContent"] = optional_content(document, fitz, check)
            if count:
                if request["start"] > count:
                    reject("page_out_of_range", "The PDF metadata page is outside this source document.")
                stop = min(count, request["start"] + request["limit"] - 1)
                for page_number in range(request["start"], stop + 1):
                    check()
                    page = document.load_page(page_number - 1)
                    if page.rect.width <= 0 or page.rect.height <= 0 or page.rect.width * page.rect.height > 1_000_000_000:
                        reject("invalid_page_frame", "The PDF metadata page dimensions exceed their fixed bounds.")
                    label, truncated = bounded_text(page.get_label())
                    result["pages"].append({"pageNumber": page_number,
                        "coordinateFrame": {"coordinateSystem": "page-points-y-up", "pageNumber": page_number,
                            "width": number(page.rect.width), "height": number(page.rect.height), "rotation": page.rotation,
                            "cropBox": [number(value) for value in page.cropbox]},
                        "mediaBox": [number(value) for value in page.mediabox], "pageLabel": label or None,
                        "pageLabelTruncated": truncated, "annotations": annotations(document, page_number - 1, fitz, check)})
                result["pageWindow"]["nextStart"] = stop + 1 if stop < count else None
        check()
        result["resourceUsage"] = resource_usage()
        return result


def main():
    try:
        header = sys.stdin.buffer.readline(MAX_HEADER + 1)
        if not header.endswith(b"\n") or len(header) > MAX_HEADER:
            reject("invalid_request", "The PDF metadata header exceeds its fixed byte bound.")
        request = validate_request(json.loads(header))
        apply_limits(request)
        content = sys.stdin.buffer.read(MAX_INPUT + 1)
        if not 1 <= len(content) <= MAX_INPUT:
            reject("source_limit_exceeded", "PDF metadata source must contain between 1 byte and 32 MiB.")
        if not hmac.compare_digest(sha(content), request["sourceSha256"]):
            reject("source_sha_mismatch", "The PDF metadata raw source SHA256 changed.")
        if b"%PDF-" not in content[:1024]:
            reject("invalid_pdf", "The metadata source is not a PDF document.")
        import pymupdf as fitz
        if fitz.VersionBind != PINNED_PARSER:
            reject("renderer_unavailable", "The fixed PDF metadata parser version changed.")
        fitz.TOOLS.mupdf_display_errors(False)
        fitz.TOOLS.mupdf_display_warnings(False)
        result = extract(content, request, fitz)
        output = encoded(result) + b"\n"
        if len(output) > MAX_OUTPUT:
            reject("metadata_limit_exceeded", "The PDF metadata output exceeds its fixed byte bound; request a smaller page window.")
        sys.stdout.buffer.write(output)
        sys.stdout.buffer.flush()
        return 0
    except MetadataError as error:
        code, message = error.code, error.public_message
    except (MemoryError, OverflowError):
        code, message = "requires_capacity", "The PDF metadata exceeded its fixed memory or processing bounds."
    except (json.JSONDecodeError, UnicodeError):
        code, message = "invalid_request", "The PDF metadata header is invalid UTF-8 JSON."
    except ImportError:
        code, message = "renderer_unavailable", "The fixed PDF metadata runtime is unavailable."
    except Exception:
        code, message = "invalid_pdf", "The PDF metadata could not be read safely."
    error = {"ok": False, "kind": "drawing_document_metadata", "schemaVersion": SCHEMA,
        "code": code, "error": message, "quantityEligible": False}
    try:
        sys.stdout.buffer.write(encoded(error) + b"\n")
        sys.stdout.buffer.flush()
    except (BrokenPipeError, MemoryError):
        pass
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
