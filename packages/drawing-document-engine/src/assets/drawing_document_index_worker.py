"""Complete, bounded native PDF evidence emitted as a sealed-index NDJSON stream.

The fixed worker reads one <=8 KiB JSON header then authorized PDF bytes on stdin.
It emits <=32 KiB header/record/summary/error lines, never a PDF, PNG, or base64.
The old drawing_document_worker.py sample/render contract is intentionally untouched.
"""
from __future__ import annotations

import gc
import hashlib
import hmac
import importlib.util
import json
import math
from pathlib import Path
import re
import sys
import time

SCHEMA = "drawing-document-index.v1"
PINNED_PARSER = "1.27.2.3"
MAX_INPUT_BYTES = 32 * 1024 * 1024
MAX_PAGES = 500
MAX_REQUEST_BYTES = 8192
MAX_LINE_BYTES = 32 * 1024
MAX_OUTPUT_BYTES = 512 * 1024 * 1024
MAX_RECORDS = 1_000_000
MAX_PATHS = 250_000
MAX_ITEMS = 1_000_000
MAX_TEXT_CHARACTERS = 2_000_000
MAX_TEXT_SPANS = 100_000
MAX_IMAGES = 100_000
MAX_CONTEXTS = 100_000
TEXT_GLYPHS_PER_PART = 128
EXTRACTION_SECONDS = 115

# -I removes the script directory from sys.path. Load only this fixed adjacent
# implementation, never any module/path named by the caller.
_geometry_path = Path(__file__).with_name("drawing_document_index_geometry.py")
_geometry_spec = importlib.util.spec_from_file_location("foundry_pdf_index_geometry", _geometry_path)
if _geometry_spec is None or _geometry_spec.loader is None:
    raise RuntimeError("The fixed PDF geometry runtime is unavailable.")
geometry = importlib.util.module_from_spec(_geometry_spec)
_geometry_spec.loader.exec_module(geometry)


class WorkerError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.public_message = message


def reject(code, message):
    raise WorkerError(code, message)


def encoded(value):
    try:
        return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8") + b"\n"
    except (TypeError, ValueError, UnicodeError):
        reject("invalid_native_evidence", "The PDF parser returned evidence that cannot be safely encoded.")


class NdjsonWriter:
    def __init__(self, output):
        self.output = output
        self.bytes = 0

    def __call__(self, message):
        line = encoded(message)
        if len(line) > MAX_LINE_BYTES:
            reject("record_limit_exceeded", "A PDF evidence record exceeds the fixed line limit.")
        if self.bytes + len(line) > MAX_OUTPUT_BYTES:
            reject("index_limit_exceeded", "The complete page index exceeds its fixed byte budget.")
        self.output.write(line)
        self.bytes += len(line)


def integer(value, minimum=0, maximum=2_147_483_647):
    if isinstance(value, bool) or not isinstance(value, int) or not minimum <= value <= maximum:
        reject("invalid_native_evidence", "The PDF parser returned invalid integer metadata.")
    return value


def native_integer(value, default=-1):
    if value is None:
        return default
    try:
        result = int(value)
    except (TypeError, ValueError, OverflowError):
        reject("invalid_native_evidence", "The PDF parser returned invalid integer metadata.")
    if result != value or not -1 <= result <= 2_147_483_647:
        reject("invalid_native_evidence", "The PDF parser returned invalid integer metadata.")
    return result


def source_string(value, maximum=4096):
    if not isinstance(value, str):
        reject("invalid_native_evidence", "The PDF parser returned invalid text metadata.")
    if len(value.encode("utf-8")) > maximum:
        reject("record_limit_exceeded", "A PDF source text attribute exceeds the fixed record budget.")
    return value


def short_metadata(value, characters=160):
    return str(value)[:characters]


def validate_request(request):
    if not isinstance(request, dict):
        reject("invalid_request", "The PDF index request is invalid.")
    allowed = {"operation", "sourceSha256", "expectedSourceSha256", "pageNumber", "rotation",
               "runtimeMemoryLimitMiB", "runtimeCpuSeconds"}
    if set(request) - allowed or request.get("operation", "index") != "index" or request.get("rotation", 0) != 0:
        reject("invalid_request", "PDF indexing accepts only its fixed source/page profile; view rotation belongs to query.")
    sha = request.get("sourceSha256", request.get("expectedSourceSha256"))
    if not isinstance(sha, str) or re.fullmatch(r"[a-f0-9]{64}", sha) is None:
        reject("invalid_request", "The PDF index requires the authorized raw source SHA256.")
    if "sourceSha256" in request and "expectedSourceSha256" in request and request["sourceSha256"] != request["expectedSourceSha256"]:
        reject("invalid_request", "The PDF index source identities disagree.")
    page_number = request.get("pageNumber", 1)
    if isinstance(page_number, bool) or not isinstance(page_number, int) or not 1 <= page_number <= MAX_PAGES:
        reject("invalid_request", "The PDF index page selector is invalid.")
    memory = request.get("runtimeMemoryLimitMiB", 192)
    if isinstance(memory, bool) or not isinstance(memory, int) or not 128 <= memory <= 512:
        reject("invalid_request", "The server PDF index memory limit is invalid.")
    cpu = request.get("runtimeCpuSeconds", 120)
    if isinstance(cpu, bool) or not isinstance(cpu, int) or not 20 <= cpu <= 120:
        reject("invalid_request", "The server PDF index CPU limit is invalid.")
    return {**request, "sourceSha256": sha, "pageNumber": page_number,
            "runtimeMemoryLimitMiB": memory, "runtimeCpuSeconds": cpu}


def apply_resource_limits(request):
    try:
        import resource
        budget = request["runtimeMemoryLimitMiB"] * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (budget, budget))
        cpu = request["runtimeCpuSeconds"]
        resource.setrlimit(resource.RLIMIT_CPU, (cpu - 1, cpu))
    except ImportError:
        pass




def _linux_current_exec_status():
    # Fixed current-exec memory-map evidence; lifetime getrusage survives exec.
    try:
        with open("/proc/self/status", "rb") as stream:
            raw = stream.read(16 * 1024 + 1)
        if len(raw) > 16 * 1024:
            raise ValueError("proc status exceeded its fixed bound")
        return raw.decode("ascii")
    except (OSError, UnicodeError, ValueError):
        reject("renderer_unavailable", "The native worker current-exec memory peak cannot be verified safely.")


def linux_current_exec_peak_rss():
    import re
    status = _linux_current_exec_status()
    lines = [line for line in status.splitlines() if line.startswith("VmHWM:")]
    if len(lines) != 1:
        reject("renderer_unavailable", "The native worker current-exec memory peak cannot be verified safely.")
    match = re.fullmatch(r"VmHWM:\s+([1-9][0-9]*)\s+kB", lines[0])
    if match is None:
        reject("renderer_unavailable", "The native worker current-exec memory peak cannot be verified safely.")
    return int(match.group(1))


def resource_usage():
    peak = None
    cpu = round(time.process_time(), 6)
    protection = "input_output_and_supervisor_wall_time"
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes

        class Counters(ctypes.Structure):
            _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD),
                        ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                        ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]

        value = Counters()
        value.cb = ctypes.sizeof(value)
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.GetCurrentProcess.restype = wintypes.HANDLE
        psapi = ctypes.WinDLL("psapi", use_last_error=True)
        psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD]
        if psapi.GetProcessMemoryInfo(kernel.GetCurrentProcess(), ctypes.byref(value), value.cb):
            peak = math.ceil(value.PeakWorkingSetSize / 1024)
    else:
        try:
            import resource
            usage = resource.getrusage(resource.RUSAGE_SELF)
            peak = linux_current_exec_peak_rss() if sys.platform == "linux" else int(usage.ru_maxrss / 1024) if sys.platform == "darwin" else int(usage.ru_maxrss)
            cpu = round(usage.ru_utime + usage.ru_stime, 6)
            protection = "posix_address_space_and_cpu_with_supervisor_rss"
        except ImportError:
            pass
    return {"peakRssKiB": peak, "cpuSeconds": cpu, "protection": protection}


def parser_profile(fitz):
    identity = {"schemaVersion": SCHEMA, "parserVersion": fitz.VersionBind,
                "workerSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                "geometrySha256": hashlib.sha256(_geometry_path.read_bytes()).hexdigest(),
                "coordinates": "original-rotation-crop-page-points-y-up", "precision": geometry.PRECISION,
                "vectorStrategy": "extended-callback-paint-contiguous-fill-stroke-merge",
                "textStrategy": "rawdict-no-image-source-order-glyph-parts",
                "optionalContentPolicy": "document-default", "textGlyphsPerPart": TEXT_GLYPHS_PER_PART}
    digest = hashlib.sha256(json.dumps(identity, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    return "pymupdf:" + fitz.VersionBind + ":" + digest


def frame(page, page_number):
    coordinates = geometry.PageCoordinates(tuple(page.rotation_matrix), page.rect.width, page.rect.height)
    result = {"coordinateSystem": "page-points-y-up", "pageNumber": page_number,
              "width": coordinates.width, "height": coordinates.height, "rotation": page.rotation,
              "cropBox": [geometry.number(value) for value in page.cropbox]}
    return result, coordinates


def page_metadata(document, page, coordinates):
    fonts = page.get_fonts(full=False)
    groups = document.get_ocgs()
    configuration = document.get_layer()
    configuration_hash = hashlib.sha256(json.dumps(configuration, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    user_unit_type, user_unit_value = document.xref_get_key(page.xref, "UserUnit")
    font_entries = [[short_metadata(value) if isinstance(value, str) else value for value in font]
                    for font in fonts[:64]]
    group_entries = [{"xref": int(xref), "name": short_metadata(group.get("name", "")),
                      "on": bool(group.get("on")), "intent": [short_metadata(value, 40) for value in group.get("intent", [])[:8]]}
                     for xref, group in list(groups.items())[:64]]
    metadata = {"originalRotation": page.rotation, "mediaBox": [geometry.number(value) for value in page.mediabox],
                "cropBox": [geometry.number(value) for value in page.cropbox],
                "documentFormat": short_metadata(document.metadata.get("format", "PDF"), 24),
                "userUnit": {"sourceType": user_unit_type,
                             "sourceValue": None if user_unit_type == "null" else short_metadata(user_unit_value, 64),
                             "coordinatePolicy": "native-parser-normalized; not-engineering-units"},
                "muPdfToRotatedPageMatrix": list(coordinates.matrix),
                "pdfToMuPdfMatrix": [geometry.number(value) for value in page.transformation_matrix],
                "canonicalToViewerPolicy": "query-applies-only-additional-view-rotation",
                "pageLabel": short_metadata(page.get_label()), "repaired": bool(document.is_repaired),
                "fonts": {"count": len(fonts), "entries": font_entries, "entriesTruncated": len(fonts) > len(font_entries),
                          "namesTruncated": any(isinstance(value, str) and len(value) > 160 for font in fonts for value in font)},
                "optionalContent": {"policy": "document-default", "configurationSha256": configuration_hash,
                                    "groupCount": len(groups), "groups": group_entries,
                                    "groupsTruncated": len(groups) > len(group_entries),
                                    "namesTruncated": any(len(str(group.get("name", ""))) > 160 for group in groups.values())},
                "availability": {"vectorPaintAttributes": True, "vectorLayers": True,
                                 "vectorClipGroupContexts": True, "nativeTextGlyphs": True,
                                 "nativeTextGlyphIds": False, "nativeTextSyntheticFlag": True,
                                 "nativeTextGlyphQuads": False, "nativeTextPaintSequence": False,
                                 "nativeTextLayers": False, "textImageClipAssociation": False,
                                 "hiddenOptionalContent": False, "softMasksAndShadings": False,
                                 "separatelyClassifiedAnnotationGeometry": False, "imageXrefs": False},
                "textAllocation": "native-page-bounded-rawdict; streamed-record-output",
                "vectorAllocation": "one-native-path-plus-one-pending-path; streamed-record-output",
                "textOrder": "native-source-order; no-reading-order-inference",
                "boundsPolicy": "segment-geometric-bounds; stroke-width-and-visibility-not-expanded",
                "imageTransformPolicy": "normalized-image-square-to-canonical-page",
                "inactiveStylePolicy": "non-applicable-fields-have-fixed-neutral-sentinels; inspect-style-type",
                "unsupportedRendering": ["hidden-OCG-alternatives", "softmasks", "shadings",
                                         "exact-text-image-clip-association", "annotation-type-classification"],
                "limits": {"sourceBytes": MAX_INPUT_BYTES, "pages": MAX_PAGES, "lineBytes": MAX_LINE_BYTES,
                           "indexBytes": MAX_OUTPUT_BYTES, "records": MAX_RECORDS, "paths": MAX_PATHS,
                           "items": MAX_ITEMS, "textCharacters": MAX_TEXT_CHARACTERS, "textSpans": MAX_TEXT_SPANS,
                           "textGlyphsPerPart": TEXT_GLYPHS_PER_PART}}
    # Bound even unusually long or numerous native font/OCG names. Counts and
    # truncation are explicit; full path/text source rows are never truncated.
    while len(encoded(metadata)) > 24 * 1024:
        if len(font_entries) >= len(group_entries) and font_entries:
            del font_entries[len(font_entries) // 2:]
            metadata["fonts"]["entriesTruncated"] = True
        elif group_entries:
            del group_entries[len(group_entries) // 2:]
            metadata["optionalContent"]["groupsTruncated"] = True
        else:
            reject("metadata_limit_exceeded", "The PDF page metadata exceeds its fixed header limit.")
    return metadata



def contiguous_native_paints(previous, drawing):
    # The vector callback omits text/image paints. Equal adjacent callback
    # geometry alone therefore does not prove consecutive page-paint events.
    before, after = previous.get("seqno"), drawing.get("seqno")
    if isinstance(before, bool) or isinstance(after, bool) or not isinstance(before, int) \
            or not isinstance(after, int) or before < 0 or after != before + 1:
        return False
    if (previous.get("layer") or "") != (drawing.get("layer") or "") \
            or previous.get("scissor") != drawing.get("scissor") \
            or bool(previous.get("closePath", False)) != bool(drawing.get("closePath", False)):
        return False
    # Fill opacity and stroke opacity are distinct applicable paint values:
    # retain both, including a genuine B operator with different ca and CA.
    return all(previous.get(key) == drawing.get(key)
               for key in ("opacity", "blendmode", "isolated", "knockout"))


def native_style(drawing):
    def color(name):
        values = drawing.get(name)
        return None if values is None else [geometry.number(value) for value in values]

    line_cap = drawing.get("lineCap", (0, 0, 0))
    return {"type": source_string(drawing.get("type", ""), 16), "stroke": color("color"), "fill": color("fill"),
            "width": geometry.number(drawing.get("width", 0)),
            "strokeOpacity": geometry.number(drawing.get("stroke_opacity", 1)),
            "fillOpacity": geometry.number(drawing.get("fill_opacity", 1)),
            "dash": source_string(drawing.get("dashes", "[] 0"), 2048),
            "lineCap": [geometry.number(value) for value in line_cap],
            "lineJoin": geometry.number(drawing.get("lineJoin", 0)),
            "closePath": bool(drawing.get("closePath", False)), "evenOdd": bool(drawing.get("even_odd", False))}


class EvidenceStream:
    def __init__(self, source_sha, page_number, profile, coordinates, fitz, emit):
        self.identity = [SCHEMA, source_sha, page_number, profile]
        self.coordinates, self.fitz, self.emit = coordinates, fitz, emit
        self.started = time.monotonic()
        self.counts = {"recordCount": 0, "pathCount": 0, "segmentCount": 0, "textCount": 0,
                       "textCharacters": 0, "imageCount": 0, "clipCount": 0, "contextCount": 0,
                       "unsupportedItemCount": 0}
        self.geometry_complete = True
        self.contexts = []
        self.source_ordinal = 0
        self.pending = None
        self.callback_error = None
        self.native_items = 0
        self.native_text_spans = 0
        self.unmapped_text = False

    def identity_id(self, prefix, *parts):
        data = json.dumps([*self.identity, prefix, *parts], ensure_ascii=False, separators=(",", ":")).encode()
        return "pdf-" + prefix + ":" + hashlib.sha256(data).hexdigest()

    def check_deadline(self):
        if time.monotonic() - self.started > EXTRACTION_SECONDS:
            reject("requires_capacity", "The PDF page exceeded its bounded native indexing deadline.")

    def record(self, record):
        self.check_deadline()
        if self.counts["recordCount"] >= MAX_RECORDS:
            reject("index_limit_exceeded", "The page exceeds its fixed native evidence record budget.")
        record["ordinal"] = self.counts["recordCount"]
        record["quantityEligible"] = False
        self.emit({"type": "record", "record": record})
        self.counts["recordCount"] += 1

    def active_contexts(self, level):
        while self.contexts and self.contexts[-1][0] >= level:
            self.contexts.pop()
        return [identifier for _, identifier in self.contexts]

    def base(self, identifier, bounds, drawing, context_ids, level):
        result = {"id": identifier, "bounds": bounds, "layer": source_string(drawing.get("layer") or "", 4096),
                  "nativeSequence": native_integer(drawing.get("seqno")), "clipLevel": level,
                  "contextIds": context_ids}
        if drawing.get("scissor") is not None:
            result["scissor"] = self.coordinates.bounds(drawing["scissor"])
        return result

    def path(self, drawing, source_ordinal, context_ids):
        self.counts["pathCount"] += 1
        if self.counts["pathCount"] > MAX_PATHS:
            reject("index_limit_exceeded", "The page exceeds its fixed native path budget.")
        path_id = self.identity_id("path", source_ordinal, native_integer(drawing.get("seqno")))
        self.items(drawing, path_id, context_ids, "vector")

    def items(self, drawing, path_id, context_ids, record_kind):
        style = native_style(drawing)
        level = native_integer(drawing.get("level"), 0)
        for index, item in enumerate(drawing.get("items", [])):
            self.native_items += 1
            if self.native_items > MAX_ITEMS:
                reject("index_limit_exceeded", "The page exceeds its fixed native segment budget.")
            normalized = self.coordinates.path_item(item, self.fitz)
            if normalized is None:
                self.counts["unsupportedItemCount"] += 1
                self.geometry_complete = False
                continue
            shape, points, bounds = normalized
            record = {**self.base(self.identity_id(record_kind, path_id, index), bounds, drawing, context_ids, level),
                      "kind": record_kind, "pathId": path_id, "segmentIndex": index,
                      "shape": shape, "points": points, "style": style}
            if shape == "rectangle" and len(item) >= 3 and item[2] in (-1, 1):
                record["rectangleOrientation"] = int(item[2])
            self.record(record)
            self.counts["clipCount" if record_kind == "clip" else "segmentCount"] += 1

    def context(self, drawing, source_ordinal):
        if self.counts["contextCount"] >= MAX_CONTEXTS:
            reject("index_limit_exceeded", "The page exceeds its fixed native clip/group context budget.")
        level = native_integer(drawing.get("level"), 0)
        parents = self.active_contexts(level)
        identifier = self.identity_id("context", source_ordinal, drawing["type"])
        rectangle = drawing.get("scissor", drawing.get("rect"))
        bounds = self.coordinates.bounds(rectangle) if rectangle is not None else [0, 0, self.coordinates.width, self.coordinates.height]
        record = {**self.base(identifier, bounds, drawing, parents, level), "kind": "context", "contextType": drawing["type"]}
        if drawing["type"] == "group":
            record.update({"isolated": bool(drawing.get("isolated", False)), "knockout": bool(drawing.get("knockout", False)),
                           "opacity": geometry.number(drawing.get("opacity", 1)), "blendMode": source_string(drawing.get("blendmode", "Normal"), 256)})
        self.record(record)
        self.counts["contextCount"] += 1
        self.contexts.append((level, identifier))
        if drawing["type"] == "clip":
            self.items(drawing, self.identity_id("clip-path", source_ordinal), [*parents, identifier], "clip")

    def flush_path(self):
        if self.pending is not None:
            drawing, ordinal, context_ids = self.pending
            self.pending = None
            self.path(drawing, ordinal, context_ids)

    def callback(self, drawing):
        # PyMuPDF clears exceptions raised inside the native callback. Capture
        # the first failure, retain no later evidence and rethrow after traversal.
        if self.callback_error is not None:
            return
        try:
            self.check_deadline()
            ordinal = self.source_ordinal
            self.source_ordinal += 1
            path_type = drawing.get("type")
            if path_type in ("clip", "group"):
                self.flush_path()
                self.context(drawing, ordinal)
                return
            if path_type not in ("f", "s", "fs"):
                self.flush_path()
                self.counts["unsupportedItemCount"] += max(1, len(drawing.get("items", [])))
                self.geometry_complete = False
                return
            level = native_integer(drawing.get("level"), 0)
            contexts = self.active_contexts(level)
            if self.pending is not None:
                previous, _, previous_contexts = self.pending
                if previous.get("type") == "f" and path_type == "s" and previous.get("items") == drawing.get("items") \
                        and previous_contexts == contexts and previous.get("level", 0) == level \
                        and contiguous_native_paints(previous, drawing):
                    for key, value in drawing.items():
                        if key not in previous:
                            previous[key] = value
                    previous["type"] = "fs"
                    return
                self.flush_path()
            self.pending = (drawing, ordinal, contexts)
        except BaseException as error:
            self.callback_error = error
            self.pending = None

    def text(self, page):
        # A complete native TextPage/rawdict may allocate before Python sees its
        # character count. Child AS/RSS enforcement protects this stage; the
        # contract explicitly promises page-bounded allocation, not native streaming.
        raw = page.get_text("rawdict", flags=self.fitz.TEXTFLAGS_RAWDICT & ~self.fitz.TEXT_PRESERVE_IMAGES, sort=False)
        for block_index, block in enumerate(raw.get("blocks", [])):
            if block.get("type") != 0:
                continue
            for line_index, line in enumerate(block.get("lines", [])):
                direction = self.coordinates.direction(line.get("dir", (1, 0)))
                for span_index, span in enumerate(line.get("spans", [])):
                    self.native_text_spans += 1
                    if self.native_text_spans > MAX_TEXT_SPANS:
                        reject("index_limit_exceeded", "The page exceeds its fixed native text span budget.")
                    characters = span.get("chars", [])
                    if not characters:
                        continue
                    for offset in range(0, len(characters), TEXT_GLYPHS_PER_PART):
                        self.check_deadline()
                        part = offset // TEXT_GLYPHS_PER_PART
                        glyphs = []
                        for character in characters[offset:offset + TEXT_GLYPHS_PER_PART]:
                            text = source_string(character.get("c", ""), 64)
                            glyphs.append({"unicode": text, "origin": self.coordinates.xy(character["origin"]),
                                           "bounds": self.coordinates.bounds(character["bbox"]),
                                           "synthetic": bool(character.get("synthetic", False))})
                            self.unmapped_text = self.unmapped_text or "\ufffd" in text or "\x00" in text
                        text = "".join(character["unicode"] for character in glyphs)
                        self.counts["textCharacters"] += len(text)
                        if self.counts["textCharacters"] > MAX_TEXT_CHARACTERS:
                            reject("index_limit_exceeded", "The page exceeds its fixed native text character budget.")
                        bounds = geometry.bounds_union(character["bounds"] for character in glyphs)
                        record = {"id": self.identity_id("text", block_index, line_index, span_index, part),
                                  "kind": "text", "bounds": bounds, "layer": "", "nativeSequence": -1,
                                  "clipLevel": -1, "contextIds": [], "text": text,
                                  "font": source_string(span.get("font", ""), 2048),
                                  "fontSize": geometry.number(span.get("size", 0)),
                                  "flags": native_integer(span.get("flags"), 0), "color": native_integer(span.get("color"), 0),
                                  "origin": glyphs[0]["origin"], "direction": direction,
                                  "writingMode": native_integer(line.get("wmode"), 0),
                                  "blockNumber": block_index, "lineNumber": line_index,
                                  "spanNumber": span_index, "partNumber": part, "glyphs": glyphs}
                        self.record(record)
                        self.counts["textCount"] += 1
        raw = None
        gc.collect()

    def images(self, page):
        images = page.get_image_info(hashes=False, xrefs=False)
        if len(images) > MAX_IMAGES:
            reject("index_limit_exceeded", "The page exceeds its fixed displayed-image occurrence budget.")
        for index, image in enumerate(images):
            record = {"id": self.identity_id("image", index), "kind": "image",
                      "bounds": self.coordinates.bounds(image["bbox"]), "layer": "", "nativeSequence": -1,
                      "clipLevel": -1, "contextIds": [], "xref": native_integer(image.get("xref"), 0),
                      "pixelWidth": native_integer(image.get("width"), 0), "pixelHeight": native_integer(image.get("height"), 0),
                      "transform": self.coordinates.image_transform(image["transform"])}
            self.record(record)
            self.counts["imageCount"] += 1

    def summary(self):
        reasons = []
        if self.counts["imageCount"]:
            reasons.append("raster_content_present")
        if self.counts["pathCount"] and self.counts["textCharacters"] == 0:
            reasons.append("outlined_text_possible")
        if self.unmapped_text:
            reasons.append("unmapped_native_text")
        return {"type": "summary", **self.counts, "complete": self.geometry_complete,
                "geometryComplete": self.geometry_complete, "textComplete": True,
                "clippingComplete": self.geometry_complete,
                "coverageScope": "document-default-visible-native-vector-items-and-vector-clip-group-contexts; "
                                 "rawdict-native-text-glyphs-in-source-order; displayed-image-metadata; "
                                 "excludes-hidden-OCG-alternatives-softmasks-shadings-and-text/image-clip-association",
                "fallbackReasons": reasons, "resourceUsage": resource_usage()}


def extract(content, request, emit):
    request = validate_request(request)
    if not isinstance(content, bytes) or not 1 <= len(content) <= MAX_INPUT_BYTES:
        reject("input_limit_exceeded", "The PDF must contain between 1 byte and 32 MiB.")
    if b"%PDF-" not in content[:1024]:
        reject("invalid_pdf", "The selected file is not a PDF document.")
    if not hmac.compare_digest(hashlib.sha256(content).hexdigest(), request["sourceSha256"]):
        reject("source_changed", "The PDF bytes no longer match the authorized raw source SHA256.")
    try:
        import pymupdf as fitz
    except ImportError:
        reject("renderer_unavailable", "The pinned PDF drawing parser is unavailable.")
    if fitz.VersionBind != PINNED_PARSER:
        reject("renderer_unavailable", "The fixed PDF drawing parser version changed.")
    fitz.TOOLS.mupdf_display_errors(False)
    fitz.TOOLS.mupdf_display_warnings(False)
    with fitz.open(stream=content, filetype="pdf") as document:
        if document.needs_pass:
            reject("requires_password", "This PDF requires a password; encrypted input is not enabled.")
        if not 1 <= document.page_count <= MAX_PAGES:
            reject("page_limit_exceeded", "The PDF must contain between 1 and 500 pages.")
        if request["pageNumber"] > document.page_count:
            reject("page_out_of_range", "The requested page is outside this PDF.")
        page = document.load_page(request["pageNumber"] - 1)
        coordinate_frame, coordinates = frame(page, request["pageNumber"])
        profile = parser_profile(fitz)
        emit({"type": "header", "schemaVersion": SCHEMA, "parserProfile": profile, "parserVersion": fitz.VersionBind,
              "sourceSha256": request["sourceSha256"], "pageNumber": request["pageNumber"], "pageCount": document.page_count,
              "coordinateFrame": coordinate_frame, "metadata": page_metadata(document, page, coordinates)})
        stream = EvidenceStream(request["sourceSha256"], request["pageNumber"], profile, coordinates, fitz, emit)
        page.get_cdrawings(extended=True, callback=stream.callback)
        if stream.callback_error is not None:
            raise stream.callback_error
        stream.flush_path()
        fitz.TOOLS.store_shrink(100)
        gc.collect()
        stream.text(page)
        fitz.TOOLS.store_shrink(100)
        stream.images(page)
        emit(stream.summary())


def main():
    output = NdjsonWriter(sys.stdout.buffer)
    try:
        line = sys.stdin.buffer.readline(MAX_REQUEST_BYTES + 1)
        if not line.endswith(b"\n") or len(line) > MAX_REQUEST_BYTES:
            reject("invalid_request", "The PDF index request header exceeds its fixed byte limit.")
        try:
            request = validate_request(json.loads(line))
        except (ValueError, UnicodeError):
            reject("invalid_request", "The PDF index request header is invalid.")
        apply_resource_limits(request)
        content = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
        extract(content, request, output)
        sys.stdout.buffer.flush()
        return 0
    except BrokenPipeError:
        # The supervisor canceled/closed its read end; never turn this into a
        # misleading complete footer or retry with another output format.
        return 1
    except (MemoryError, OverflowError):
        error = {"type": "error", "code": "requires_capacity",
                 "error": "The native PDF index exceeded its configured memory or processing capacity."}
    except geometry.GeometryError:
        error = {"type": "error", "code": "invalid_page_geometry",
                 "error": "The native PDF contains unsupported non-finite or out-of-range geometry."}
    except WorkerError as failure:
        error = {"type": "error", "code": failure.code, "error": failure.public_message}
    except Exception:
        error = {"type": "error", "code": "invalid_pdf", "error": "The PDF could not be indexed safely by the native parser."}
    # The error terminal fits independently even after the normal index byte
    # budget is consumed. The supervisor must discard unsealed prefix chunks.
    try:
        sys.stdout.buffer.write(encoded(error))
        sys.stdout.buffer.flush()
    except (BrokenPipeError, MemoryError):
        pass
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
