"""Candidate source-operator proof for a bounded, simple graphics-only PDF page.

One <=4 KiB header plus authorized PDF bytes on stdin, one <=256 KiB JSON line
on stdout. The unchanged native index engine supplies the same profile/IDs.
This worker never invents an edge from a flattened closePath boolean alone.
Forms, clip, OCG, transparency, text/images and unsupported content are refused.
No API, measurement authority, engineering units or topology approval is added.
"""
from __future__ import annotations

import hashlib
import hmac
import importlib.util
import json
import math
from pathlib import Path
import re
import struct
import sys
import time

SCHEMA = "drawing-document-path-proof.v1"
MAX_REQUEST_BYTES = 4096
MAX_SOURCE_BYTES = 32 * 1024 * 1024
MAX_CONTENT_BYTES = 2 * 1024 * 1024
MAX_TOKENS = 100_000
MAX_OPERATORS = 25_000
MAX_PAINTS = 256
MAX_STREAMS = 32
MAX_PATH_SEGMENTS = 1024
MAX_OUTPUT_BYTES = 256 * 1024
MAX_SECONDS = 20

_index_path = Path(__file__).with_name("drawing_document_index_worker.py")
_spec = importlib.util.spec_from_file_location("foundry_fixed_path_proof_index", _index_path)
if _spec is None or _spec.loader is None:
    raise RuntimeError("The fixed native index engine is unavailable.")
native = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(native)


def fail(code, message):
    raise native.WorkerError(code, message)


def value_bytes(value):
    """Canonical typed-value encoding shared with the server contract, not JSON spellings."""
    if value is None:
        return b"n"
    if isinstance(value, bool):
        return b"t" if value else b"f"
    if isinstance(value, (int, float)):
        if not math.isfinite(value):
            fail("invalid_native_evidence", "The native path contains non-finite evidence.")
        return b"d" + struct.pack(">d", 0.0 if value == 0 else float(value))
    if isinstance(value, str):
        encoded = value.encode("utf-8")
        return b"s" + struct.pack(">I", len(encoded)) + encoded
    if isinstance(value, list):
        return b"a" + struct.pack(">I", len(value)) + b"".join(value_bytes(item) for item in value)
    if isinstance(value, dict):
        keys = sorted(value)
        if any(not isinstance(key, str) or not key.isascii() for key in keys):
            fail("invalid_native_evidence", "The native evidence object keys exceed the fixed profile.")
        return b"o" + struct.pack(">I", len(keys)) + b"".join(value_bytes(key) + value_bytes(value[key]) for key in keys)
    fail("invalid_native_evidence", "The native path contains unsupported evidence types.")


def value_sha(value):
    return hashlib.sha256(value_bytes(value)).hexdigest()


def request_value(value):
    allowed = {"operation", "sourceSha256", "pageNumber", "pathId", "runtimeMemoryLimitMiB"}
    if not isinstance(value, dict) or set(value) - allowed or value.get("operation") != "path-proof":
        fail("invalid_request", "The source path proof request is invalid.")
    if not isinstance(value.get("sourceSha256"), str) or not re.fullmatch(r"[a-f0-9]{64}", value["sourceSha256"]):
        fail("invalid_request", "The source path proof requires an authorized raw PDF SHA256.")
    if not isinstance(value.get("pathId"), str) or not re.fullmatch(r"pdf-path:[a-f0-9]{64}", value["pathId"]):
        fail("invalid_request", "The source path proof requires an immutable native path ID.")
    page = value.get("pageNumber", 1)
    if isinstance(page, bool) or not isinstance(page, int) or not 1 <= page <= 500:
        fail("invalid_request", "The source path proof page is invalid.")
    memory = value.get("runtimeMemoryLimitMiB", 192)
    if isinstance(memory, bool) or not isinstance(memory, int) or not 128 <= memory <= 512:
        fail("invalid_request", "The source path proof memory policy is invalid.")
    return {**value, "pageNumber": page, "runtimeMemoryLimitMiB": memory}


class SourceOperators:
    NUMBER = re.compile(rb"[+-]?(?:\d+\.\d*|\.\d+|\d+)\Z")
    # PDF whitespace is exactly NUL, HT, LF, FF, CR and SPACE. Python \s
    # also accepts VT, while isspace() excludes the valid PDF NUL separator.
    PDF_WHITESPACE = b"\x00\x09\x0a\x0c\x0d\x20"
    TOKEN = re.compile(rb"[\x00\x09\x0a\x0c\x0d\x20]+|%[^\r\n]*|/[^\x00\x09\x0a\x0c\x0d\x20()<>\[\]{}/%]+|[^\x00\x09\x0a\x0c\x0d\x20()<>\[\]{}/%]+|[\[\]]|.", re.DOTALL)

    def __init__(self, fitz, page, coordinates, deadline):
        self.fitz, self.page, self.coordinates, self.deadline = fitz, page, coordinates, deadline
        self.ctm = fitz.Matrix(1, 0, 0, 1, 0, 0)
        self.stack, self.operands, self.array = [], [], None
        self.paths, self.edges = [], []
        self.current = self.start = self.move = self.closure = None
        self.subpaths = self.tokens = self.operators = self.paint_sequence = 0
        self.streams = []

    def check(self):
        if time.monotonic() > self.deadline:
            fail("requires_capacity", "The bounded source path proof exceeded its time policy.")

    def point(self, x, y):
        point = self.fitz.Point(x, y) * (self.ctm * self.page.transformation_matrix)
        return self.coordinates.xy((point.x, point.y))

    def args(self, count):
        values, self.operands = self.operands, []
        if len(values) != count or any(not isinstance(value, float) for value in values):
            fail("unsupported_source_operands", "The content operands do not match the qualified graphics profile.")
        return values

    def begin(self, point, location):
        self.subpaths += 1
        self.start = self.current = point
        self.move = location

    def add(self, shape, points):
        if len(self.edges) >= MAX_PATH_SEGMENTS:
            fail("requires_capacity", "The source path exceeds the bounded operator segment policy.")
        self.edges.append({"shape": shape, "points": points})
        self.current = points[-1]
        self.closure = None

    def close(self, location):
        if self.current is None:
            fail("unsupported_source_path", "A close operator has no unambiguous source subpath.")
        previous = self.current
        if previous != self.start:
            self.add("line", [previous, self.start])
        self.current = self.start
        self.closure = {**location, "points": [previous, self.start]}

    def clear(self):
        self.edges = []
        self.current = self.start = self.move = self.closure = None
        self.subpaths = 0

    def operator(self, name, location):
        self.operators += 1
        if self.operators > MAX_OPERATORS:
            fail("requires_capacity", "The source page exceeds the bounded content operator policy.")
        location = {**location, "operator": name, "operatorOrdinal": self.operators - 1}
        if name in ("Do", "BI", "ID", "EI"):
            fail("unsupported_forms_or_images", "Source path proof does not certify forms, images or inline images.")
        if name in ("W", "W*"):
            fail("unsupported_source_clipping", "Source path proof does not certify arbitrary clip operators.")
        if name in ("BMC", "BDC", "EMC", "MP", "DP"):
            fail("unsupported_optional_content", "Source path proof does not certify marked or optional content.")
        if name == "gs":
            fail("unsupported_graphics_state", "Source path proof does not certify external graphics states or transparency.")
        if name in ("BT", "ET", "Tj", "TJ", "Tf"):
            fail("unsupported_text_page", "The initial source path proof profile requires a graphics-only page.")
        if name in ("q", "Q", "cm"):
            if self.current is not None:
                fail("unsupported_path_transform", "Graphics state changes within a pending path cannot be certified by this profile.")
            values = self.args(6 if name == "cm" else 0)
            if name == "q":
                if len(self.stack) >= 32:
                    fail("requires_capacity", "The graphics state exceeds its bounded stack depth.")
                self.stack.append(self.fitz.Matrix(self.ctm))
            elif name == "Q":
                if not self.stack:
                    fail("unsupported_graphics_state", "The graphics state stack is unbalanced.")
                self.ctm = self.stack.pop()
            else:
                self.ctm = self.fitz.Matrix(*values) * self.ctm
            return
        if name in ("w", "J", "j", "M", "G", "g", "RG", "rg"):
            values = self.args(3 if name in ("RG", "rg") else 1)
            if name in ("G", "g", "RG", "rg") and any(not 0 <= value <= 1 for value in values):
                fail("unsupported_graphics_state", "The source colour operands are outside the qualified profile.")
            if name in ("J", "j") and values[0] not in (0, 1, 2):
                fail("unsupported_graphics_state", "The source join/cap operands are invalid.")
            if name in ("w", "M") and values[0] < 0:
                fail("unsupported_graphics_state", "The source width/miter operands are invalid.")
            return
        if name == "d":
            values, self.operands = self.operands, []
            if (len(values) != 2 or not isinstance(values[0], list) or not isinstance(values[1], float)
                    or len(values[0]) > 128 or any(value < 0 for value in values[0])):
                fail("unsupported_graphics_state", "The source dash operands are outside the qualified profile.")
            return
        if name == "m":
            self.begin(self.point(*self.args(2)), location)
        elif name == "re":
            x, y, width, height = self.args(4)
            points = [self.point(x, y), self.point(x + width, y), self.point(x + width, y + height), self.point(x, y + height)]
            self.begin(points[0], location)
            for index in range(4):
                self.add("line", [points[index], points[(index + 1) % 4]])
            self.closure = {**location, "points": [points[3], points[0]]}
        elif name in ("l", "c", "v", "y"):
            if self.current is None:
                fail("unsupported_source_path", "A drawing operator lacks a current source point.")
            values = self.args({"l": 2, "c": 6, "v": 4, "y": 4}[name])
            points = [self.point(*values[index:index + 2]) for index in range(0, len(values), 2)]
            if name == "l":
                self.add("line", [self.current, points[0]])
            elif name == "c":
                self.add("bezier", [self.current, *points])
            elif name == "v":
                self.add("bezier", [self.current, self.current, *points])
            else:
                self.add("bezier", [self.current, points[0], points[1], points[1]])
        elif name == "h":
            self.args(0)
            self.close(location)
        elif name in ("S", "s", "f", "F", "f*", "B", "B*", "b", "b*"):
            self.args(0)
            if name in ("s", "b", "b*"):
                self.close(location)
            if not self.edges or self.subpaths != 1:
                fail("ambiguous_source_subpaths", "Painted source paths must have one proven moveto/subpath with nonempty geometry.")
            if len(self.paths) >= MAX_PAINTS:
                fail("requires_capacity", "The page exceeds the bounded simple-source paint policy.")
            kind = "s" if name in ("S", "s") else "f" if name in ("f", "F", "f*") else "fs"
            a, b, c, d, e, f = self.coordinates.matrix
            self.paths.append({"edges": self.edges, "moveOperator": self.move, "closeOperator": self.closure,
                               "paintOperator": location, "nativeSequence": self.paint_sequence, "paintType": kind,
                               "sourceSubpathCount": self.subpaths, "transform": {
                                   "sourceToMuPdfMatrix": list(self.ctm * self.page.transformation_matrix),
                                   "muPdfToCanonicalMatrix": [a, -b, c, -d, e, self.coordinates.height - f],
                                   "rounding": "float32-source-transform-then-six-decimal-native-frame.v1"}})
            self.paint_sequence += 2 if kind == "fs" else 1
            self.clear()
        elif name == "n":
            self.args(0)
            self.clear()
        else:
            fail("unsupported_content_operator", "The source page contains an operator outside the qualified graphics-only profile.")

    def scan(self, document):
        xrefs = self.page.get_contents()
        if not xrefs or len(xrefs) > MAX_STREAMS or document.get_ocgs():
            fail("unsupported_source_content", "The source content streams or optional-content configuration exceed the qualified profile.")
        total = 0
        for xref in xrefs:
            content = document.xref_stream(xref)
            if not isinstance(content, bytes):
                fail("unsupported_source_content", "A decoded page content stream is unavailable.")
            total += len(content)
            if total > MAX_CONTENT_BYTES:
                fail("requires_capacity", "The decoded source content exceeds its fixed byte policy.")
            self.streams.append({"xref": xref, "decodedBytes": len(content), "sha256": hashlib.sha256(content).hexdigest()})
            for match in self.TOKEN.finditer(content):
                self.check()
                token = match.group()
                if token[0] in self.PDF_WHITESPACE or token.startswith(b"%"):
                    continue
                self.tokens += 1
                if self.tokens > MAX_TOKENS:
                    fail("requires_capacity", "The source content exceeds its fixed token policy.")
                if self.NUMBER.fullmatch(token):
                    number = float(token)
                    if not math.isfinite(number) or abs(number) > 1_000_000:
                        fail("unsupported_numeric_profile", "A source content operand exceeds its bounded numeric profile.")
                    if self.array is not None:
                        self.array.append(number)
                    else:
                        self.operands.append(number)
                    if len(self.operands) > 16 or self.array is not None and len(self.array) > 128:
                        fail("unsupported_source_operands", "A source operand list exceeds its bounded profile.")
                elif token == b"[" and self.array is None:
                    self.array = []
                elif token == b"]" and self.array is not None:
                    self.operands.append(self.array)
                    self.array = None
                elif token.startswith(b"/") and self.array is None and len(token) <= 256:
                    self.operands.append(("source-name", token))
                elif self.array is not None or not re.fullmatch(rb"[A-Za-z][A-Za-z0-9*]*", token):
                    fail("unsupported_source_syntax", "Source strings, names, dictionaries or malformed syntax are outside this graphics-only profile.")
                else:
                    self.operator(token.decode("ascii"), {"contentXref": xref, "byteOffset": match.start()})
        if self.operands or self.array is not None or self.current is not None or self.stack:
            fail("unsupported_source_content", "The decoded page content ends with an incomplete path, operands or graphics state.")
        return self.paths


def expanded(records):
    edges = []
    for row in records:
        if row["shape"] in ("line", "bezier"):
            edges.append({"shape": row["shape"], "points": row["points"]})
        else:
            points = row["points"]
            # Native +1 means counter-clockwise; the index's fixed tl,tr,br,bl
            # corners are clockwise after y-up conversion. Preserve source winding.
            if row["shape"] == "rectangle" and row.get("rectangleOrientation") == 1:
                points = [points[0], *reversed(points[1:])]
            edges.extend({"shape": "line", "points": [point, points[(index + 1) % len(points)]]}
                         for index, point in enumerate(points))
    return edges


def same_edges(a, b, closed=False):
    if a == b:
        return True
    return closed and len(a) == len(b) and any(a == b[offset:] + b[:offset] for offset in range(len(b)))


def proof(content, request):
    request = request_value(request)
    if not isinstance(content, bytes) or not 1 <= len(content) <= MAX_SOURCE_BYTES or b"%PDF-" not in content[:1024]:
        fail("invalid_source", "The authorized source is not a bounded PDF document.")
    if not hmac.compare_digest(hashlib.sha256(content).hexdigest(), request["sourceSha256"]):
        fail("source_changed", "The source bytes differ from the authorized raw PDF SHA256.")
    import pymupdf as fitz
    if fitz.VersionBind != native.PINNED_PARSER:
        fail("renderer_unavailable", "The pinned source/native PDF parser version changed.")
    fitz.TOOLS.mupdf_display_errors(False)
    fitz.TOOLS.mupdf_display_warnings(False)
    deadline = time.monotonic() + MAX_SECONDS
    with fitz.open(stream=content, filetype="pdf") as document:
        if document.needs_pass or document.is_repaired or not 1 <= document.page_count <= 500 or request["pageNumber"] > document.page_count:
            fail("unsupported_source_document", "Encrypted, repaired or invalid source pages are outside this proof profile.")
        page = document.load_page(request["pageNumber"] - 1)
        frame, coordinates = native.frame(page, request["pageNumber"])
        trace = SourceOperators(fitz, page, coordinates, deadline)
        source_paths = trace.scan(document)
    groups, header, summary, previous, before, after = {}, None, None, None, None, None
    def capture(message):
        nonlocal header, summary, previous, before, after
        trace.check()
        if message["type"] == "header":
            header = message
        elif message["type"] == "summary":
            summary = message
        else:
            row = message["record"]
            if row["kind"] != "vector" or row["contextIds"] or row["clipLevel"] != 0:
                fail("unsupported_native_context", "The native page contains clip/group or non-vector context outside this proof profile.")
            group = groups.setdefault(row["pathId"], [])
            if len(groups) > MAX_PAINTS or len(group) >= MAX_PATH_SEGMENTS:
                fail("requires_capacity", "The native page exceeds the bounded simple-source path policy.")
            if row["pathId"] == request["pathId"] and not group:
                before = previous
            if previous and previous["pathId"] == request["pathId"] and row["pathId"] != request["pathId"] and after is None:
                after = row
            group.append(row)
            previous = row
    native.extract(content, {"operation": "index", "sourceSha256": request["sourceSha256"], "pageNumber": request["pageNumber"],
                             "runtimeMemoryLimitMiB": request["runtimeMemoryLimitMiB"], "runtimeCpuSeconds": 20}, capture)
    if header["coordinateFrame"] != frame or not summary["complete"] or not summary["geometryComplete"] or summary["unsupportedItemCount"]:
        fail("native_source_mismatch", "The complete native frame or coverage differs from the qualified source proof.")
    if len(groups) != len(source_paths):
        fail("paint_occurrence_mismatch", "Source paint occurrences do not correspond one-to-one with native path groups.")
    selected = None
    for rows, source_path in zip(groups.values(), source_paths):
        first = rows[0]
        if any(row["segmentIndex"] != index or row["ordinal"] != first["ordinal"] + index
               or row["nativeSequence"] != source_path["nativeSequence"] or row["style"]["type"] != source_path["paintType"]
               or row["style"] != first["style"] or row["layer"] != first["layer"] for index, row in enumerate(rows)):
            fail("paint_occurrence_mismatch", "Source paint identity, style or native segment sequence is ambiguous.")
        edges = expanded(rows)
        closed = edges[0]["points"][0] == edges[-1]["points"][-1]
        derived = False
        if not same_edges(edges, source_path["edges"], closed):
            closure = source_path["closeOperator"]
            if (not first["style"]["closePath"] or not closure or closed or closure["operator"] not in ("h", "s", "b", "b*")
                    or closure["points"] != [edges[-1]["points"][-1], edges[0]["points"][0]]
                    or not same_edges(edges, source_path["edges"][:-1])):
                fail("source_operator_native_mismatch", "The native geometry cannot be matched exactly to a qualified source operator path.")
            derived = True
        if any(left["points"][-1] != right["points"][0] for left, right in zip(edges, edges[1:])):
            fail("ambiguous_source_subpaths", "The native item chain is discontinuous despite its source paint grouping.")
        if first["pathId"] == request["pathId"]:
            selected = (rows, source_path, edges, closed, derived)
    if selected is None:
        fail("path_not_found", "The immutable selected path is absent from this source/profile/page.")
    rows, source_path, edges, closed, derived = selected
    if not closed and not derived:
        fail("source_close_operator_missing", "The source path has no explicit, unambiguous closing operator; fill-only closure is not assumed.")
    def bookend(row, boundary):
        if row is None:
            return {"kind": boundary}
        return {"kind": "record", "record": {"id": row["id"], "ordinal": row["ordinal"]},
                "recordKind": row["kind"], "pathId": row["pathId"], "recordSha256": value_sha(row)}
    return {"ok": True, "kind": "drawing_document_path_proof", "schemaVersion": SCHEMA,
            "sourceSha256": request["sourceSha256"], "pageNumber": request["pageNumber"], "parserProfile": header["parserProfile"],
            "parserVersion": fitz.VersionBind, "coordinateFrame": frame,
            "qualification": {"scope": "simple-graphics-page-with-source-content-operator-proof", "complete": True,
                              "contentStreams": trace.streams, "operatorCount": trace.operators, "paintOccurrenceCount": len(source_paths),
                              "unsupported": []},
            "path": {"pathId": request["pathId"], "nativeSequence": rows[0]["nativeSequence"], "sourceSubpathCount": 1,
                     "records": [{"id": row["id"], "ordinal": row["ordinal"], "segmentIndex": row["segmentIndex"]} for row in rows],
                     "nativeRecordsSha256": value_sha(rows), "styleSha256": value_sha(rows[0]["style"]),
                     "indexRecordCount": summary["recordCount"], "before": bookend(before, "index_start"), "after": bookend(after, "index_end"),
                     "moveOperator": source_path["moveOperator"], "closeOperator": source_path["closeOperator"],
                     "paintOperator": source_path["paintOperator"], "transform": source_path["transform"],
                     "closure": {"origin": "source_close_operator", "derivedEdgeRequired": derived,
                                 "points": [edges[-1]["points"][-1], edges[0]["points"][0]], "nativeExplicitlyClosed": closed}},
            "quantityEligible": False, "requiresHumanReview": True,
            "limitations": ["Qualified source-operator/transform/paint correspondence only; no simple-area topology, calibration or engineering approval.",
                            "Graphics-only pages; forms, images/text, clips, OCG and external graphics states are unsupported and refused.",
                            "The receiving server must validate this worker proof against the current authorized sealed source/index/complete path and bookends."],
            "resourceUsage": native.resource_usage()}


def main():
    try:
        line = sys.stdin.buffer.readline(MAX_REQUEST_BYTES + 1)
        if not line.endswith(b"\n") or len(line) > MAX_REQUEST_BYTES:
            fail("invalid_request", "The source path proof header exceeds its fixed byte policy.")
        request = request_value(json.loads(line))
        native.apply_resource_limits({"runtimeMemoryLimitMiB": request["runtimeMemoryLimitMiB"], "runtimeCpuSeconds": 20})
        result = proof(sys.stdin.buffer.read(MAX_SOURCE_BYTES + 1), request)
        output = native.encoded(result)
        if len(output) > MAX_OUTPUT_BYTES:
            fail("requires_capacity", "The source path certificate exceeds its fixed output policy.")
        sys.stdout.buffer.write(output)
        sys.stdout.buffer.flush()
        return 0
    except BrokenPipeError:
        return 1
    except (MemoryError, OverflowError):
        error = {"ok": False, "code": "requires_capacity", "error": "The source path proof exceeded its available processing capacity."}
    except native.WorkerError as failure:
        error = {"ok": False, "code": failure.code, "error": failure.public_message}
    except (ValueError, UnicodeError, native.geometry.GeometryError):
        error = {"ok": False, "code": "invalid_source", "error": "The source path proof contains invalid PDF, request or numeric evidence."}
    except Exception:
        error = {"ok": False, "code": "unsupported_source_document", "error": "The PDF source path could not be certified safely."}
    error.update({"quantityEligible": False, "requiresHumanReview": True})
    sys.stdout.buffer.write(native.encoded(error))
    sys.stdout.buffer.flush()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
