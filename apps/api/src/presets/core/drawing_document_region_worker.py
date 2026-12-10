"""Bounded original-PDF ROI raster for the existing sealed OCR pipeline.

The ROI is in effective rotated page points, x-right / y-up. PyMuPDF's pinned
get_pixmap delegates to a rotated DisplayList, so its clip uses effective y-down
coordinates. Do not derotate that clip or reapply the original CropBox offset.
Pixmap integer bounds round outward; imageToPage describes the actual raster
extent rather than pretending pixel (0,0) is the requested ROI's exact corner.
"""
from __future__ import annotations

import gc
import hashlib
import json
import math
import re
import struct
import sys
import time

MAX_HEADER_BYTES = 4096
MAX_INPUT_BYTES = 32 * 1024 * 1024
MAX_PAGES = 500
MAX_PNG_BYTES = 6 * 1024 * 1024
MAX_EDGE = 960
MAX_DPI = 600
MAX_PIXELS = 921600
PARSER_VERSION = "1.27.2.3"
FRAME_KEYS = {"coordinateSystem", "pageNumber", "width", "height", "rotation", "cropBox"}
REQUEST_KEYS = {"operation", "sourceSha256", "pageNumber", "rotation", "expectedFrame", "roi",
                "maxEdge", "maxDpi", "runtimeMemoryLimitMiB", "pixelsPerPagePoint"}


class RegionError(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def reject(code, message):
    raise RegionError(code, message)


def finite(value):
    return type(value) in (int, float) and abs(value) <= 1_000_000 and math.isfinite(value)


def positive_integer(value, maximum):
    return type(value) is int and 1 <= value <= maximum


def frame_number(value):
    if not finite(value):
        reject("invalid_page_frame", "The PDF page coordinate range exceeds the supported limit.")
    result = round(float(value), 6)
    return 0.0 if result == 0 else result


def page_frame(page, page_number):
    width, height = frame_number(page.rect.width), frame_number(page.rect.height)
    if width <= 0 or height <= 0 or width * height > 1_000_000_000:
        reject("invalid_page_frame", "The PDF page dimensions exceed the supported limit.")
    return {"coordinateSystem": "page-points-y-up", "pageNumber": page_number,
            "width": width, "height": height, "rotation": page.rotation,
            "cropBox": [frame_number(value) for value in page.cropbox]}


def validate_request(request, *, density_limit=4, max_edge=MAX_EDGE, max_dpi=MAX_DPI, memory_limit=192):
    if not isinstance(request, dict) or set(request) - REQUEST_KEYS or REQUEST_KEYS - {"runtimeMemoryLimitMiB", "pixelsPerPagePoint"} - set(request):
        reject("invalid_request", "The PDF region request violates its fixed input contract.")
    if request["operation"] != "region" or not isinstance(request["sourceSha256"], str) \
            or not re.fullmatch(r"[a-f0-9]{64}", request["sourceSha256"]):
        reject("invalid_request", "The PDF region operation or source SHA256 is invalid.")
    if not positive_integer(request["pageNumber"], MAX_PAGES) or type(request["rotation"]) is not int \
            or request["rotation"] not in (0, 90, 180, 270) or type(request["maxEdge"]) is not int \
            or request["maxEdge"] != max_edge or type(request["maxDpi"]) is not int or request["maxDpi"] != max_dpi:
        reject("invalid_request", "The PDF region page, rotation or fixed rendering policy is invalid.")
    memory = request.get("runtimeMemoryLimitMiB", 192)
    if type(memory) is not int or not 128 <= memory <= memory_limit:
        reject("invalid_request", "The server region renderer memory limit is invalid.")
    density = request.get("pixelsPerPagePoint")
    if "pixelsPerPagePoint" in request and (not finite(density) or density <= 0 or density > density_limit):
        reject("invalid_request", "The PDF preview density must be greater than zero and at most four pixels per page point." if density_limit == 4 else "The display density must be greater than zero and at most 64 pixels per page point.")
    expected = request["expectedFrame"]
    if not isinstance(expected, dict) or set(expected) != FRAME_KEYS \
            or expected["coordinateSystem"] != "page-points-y-up" or type(expected["pageNumber"]) is not int \
            or expected["pageNumber"] != request["pageNumber"] or type(expected["rotation"]) is not int \
            or expected["rotation"] not in (0, 90, 180, 270) \
            or not finite(expected["width"]) or not finite(expected["height"]) \
            or expected["width"] <= 0 or expected["height"] <= 0 or expected["width"] * expected["height"] > 1_000_000_000:
        reject("invalid_request", "The expected PDF region frame is invalid.")
    crop = expected["cropBox"]
    if not isinstance(crop, list) or len(crop) != 4 or not all(finite(n) for n in crop) or crop[0] >= crop[2] or crop[1] >= crop[3]:
        reject("invalid_request", "The expected PDF CropBox is invalid.")
    roi = request["roi"]
    if not isinstance(roi, list) or len(roi) != 4 or not all(finite(n) for n in roi) \
            or not 0 <= roi[0] < roi[2] <= expected["width"] or not 0 <= roi[1] < roi[3] <= expected["height"]:
        reject("invalid_roi", "The requested region lies outside the sealed effective PDF page.")
    return request


def apply_resource_limits(request):
    try:
        import resource
        limit = request.get("runtimeMemoryLimitMiB", 192) * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (limit, limit))
        resource.setrlimit(resource.RLIMIT_CPU, (18, 20))
    except ImportError:
        pass  # The TS supervisor enforces child lifetime and process memory on Windows.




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
    try:
        import resource
        usage = resource.getrusage(resource.RUSAGE_SELF)
        peak = linux_current_exec_peak_rss() if sys.platform == "linux" else usage.ru_maxrss // 1024 if sys.platform == "darwin" else usage.ru_maxrss
        return {"peakRssKiB": int(peak), "cpuSeconds": round(usage.ru_utime + usage.ru_stime, 6),
                "protection": "posix_address_space_and_cpu"}
    except ImportError:
        return {"protection": "input_output_and_wall_time", "peakRssKiB": None}


def render_region(content, request, fitz, *, density_limit=4, max_edge=MAX_EDGE, max_dpi=MAX_DPI, memory_limit=192):
    validate_request(request, density_limit=density_limit, max_edge=max_edge, max_dpi=max_dpi, memory_limit=memory_limit)
    if len(content) < 1 or len(content) > MAX_INPUT_BYTES:
        reject("input_limit", "The authorized PDF region source exceeds its fixed byte limit.")
    if hashlib.sha256(content).hexdigest() != request["sourceSha256"]:
        reject("source_changed", "The authorized PDF source SHA256 changed before region rendering.")
    if fitz.VersionBind != PARSER_VERSION:
        reject("unavailable", "The region renderer does not match the pinned PyMuPDF version.")
    started = time.monotonic()
    with fitz.open(stream=content, filetype="pdf") as document:
        if document.needs_pass or document.is_encrypted:
            reject("requires_password", "Encrypted PDF region rendering is not enabled.")
        if not 1 <= document.page_count <= MAX_PAGES:
            reject("page_limit_exceeded", "The PDF must contain between 1 and 500 pages.")
        if request["pageNumber"] > document.page_count:
            reject("page_out_of_range", "The requested PDF region page does not exist.")
        page = document.load_page(request["pageNumber"] - 1)
        original_rotation = page.rotation
        page.set_rotation((original_rotation + request["rotation"]) % 360)
        frame = page_frame(page, request["pageNumber"])
        if frame != request["expectedFrame"]:
            reject("frame_changed", "The source PDF region frame differs from the original sealed page.")
        left, bottom, right, top = request["roi"]
        # This is already rotated display-list space. No extra rotation/CropBox translation.
        clip = fitz.Rect(left, frame["height"] - top, right, frame["height"] - bottom)
        requested_scale = min((max_edge - 2) / max(right - left, top - bottom), max_dpi / 72)
        # Preview-only density cap is additive. OCR callers omit it and retain
        # their existing exact raster policy, output and memory/edge budgets.
        if "pixelsPerPagePoint" in request:
            requested_scale = min(requested_scale, request["pixelsPerPagePoint"])
        # MuPDF's native matrix uses float32; publish the exact scale it will use,
        # rounded down so its fixed DPI/edge bounds cannot be exceeded.
        encoded_scale = struct.pack(">f", requested_scale)
        scale = struct.unpack(">f", encoded_scale)[0]
        if scale > requested_scale:
            scale = struct.unpack(">f", struct.pack(">I", struct.unpack(">I", encoded_scale)[0] - 1))[0]
        if not math.isfinite(scale) or scale <= 0:
            reject("invalid_roi", "The selected PDF region cannot produce a finite raster scale.")
        pixmap = page.get_pixmap(matrix=fitz.Matrix(scale, scale), colorspace=fitz.csRGB,
                                 alpha=False, clip=clip, annots=True)
        if not 1 <= pixmap.width <= max_edge or not 1 <= pixmap.height <= max_edge \
                or pixmap.width * pixmap.height > max_edge * max_edge or pixmap.n != 3:
            reject("render_limit", "The PDF region raster exceeds the fixed RGB dimensions or is empty.")
        image_to_page = [1 / scale, 0, 0, -1 / scale, pixmap.x / scale, frame["height"] - pixmap.y / scale]
        page_bounds = [pixmap.x / scale, frame["height"] - (pixmap.y + pixmap.height) / scale,
                       (pixmap.x + pixmap.width) / scale, frame["height"] - pixmap.y / scale]
        # MuPDF float-matrix rasterization rounds out. Never conceal the actual extent.
        slack = 1 / scale + 1e-5
        if page_bounds[0] < left - slack or page_bounds[1] < bottom - slack \
                or page_bounds[2] > right + slack or page_bounds[3] > top + slack:
            reject("invalid_render_extent", "The native raster extent exceeds the bounded clip rounding policy.")
        png = pixmap.tobytes("png")
        dimensions = pixmap.width, pixmap.height
        del pixmap, page
        if len(png) > MAX_PNG_BYTES:
            reject("render_limit", "The sealed PDF region PNG exceeds its fixed byte limit.")
    gc.collect()
    if time.monotonic() - started > 18:
        reject("requires_capacity", "The PDF region exceeded its bounded rendering deadline.")
    result = {"ok": True, "kind": "drawing_document_region", "schemaVersion": 1,
              "sourceSha256": request["sourceSha256"], "coordinateFrame": frame, "roi": list(request["roi"]),
              "render": {"pixelWidth": dimensions[0], "pixelHeight": dimensions[1], "sizeBytes": len(png),
                         "sha256": hashlib.sha256(png).hexdigest(), "scale": scale,
                         "imageToPage": image_to_page, "pageBounds": page_bounds},
              "parserVersion": fitz.VersionBind, "resourceUsage": resource_usage()}
    return result, png


def unique_object(pairs):
    value = {}
    for key, item in pairs:
        if key in value:
            reject("invalid_request", "Duplicate PDF region request properties are not allowed.")
        value[key] = item
    return value


def emit_error(code, message):
    sys.stdout.buffer.write(json.dumps({"ok": False, "kind": "drawing_document_region", "schemaVersion": 1,
                                      "code": code, "error": message}, separators=(",", ":"), allow_nan=False).encode("utf-8") + b"\n")
    sys.stdout.buffer.flush()


def main():
    try:
        header = sys.stdin.buffer.readline(MAX_HEADER_BYTES + 1)
        if len(header) > MAX_HEADER_BYTES or not header.endswith(b"\n"):
            reject("invalid_request", "The PDF region request header exceeds its fixed byte limit.")
        try:
            decoded = json.loads(header, object_pairs_hook=unique_object)
        except (json.JSONDecodeError, UnicodeDecodeError, RecursionError):
            reject("invalid_request", "The PDF region header is not valid bounded JSON.")
        request = validate_request(decoded)
        apply_resource_limits(request)
        content = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
        if len(content) > MAX_INPUT_BYTES:
            reject("input_limit", "The authorized PDF region source exceeds its fixed byte limit.")
        import pymupdf as fitz
        fitz.TOOLS.mupdf_display_errors(False)
        fitz.TOOLS.mupdf_display_warnings(False)
        result, png = render_region(content, request, fitz)
        metadata = json.dumps(result, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")
        if len(metadata) > MAX_HEADER_BYTES:
            reject("output_limit", "The PDF region metadata exceeds its fixed byte limit.")
        sys.stdout.buffer.write(metadata + b"\n")
        sys.stdout.buffer.write(png)
        sys.stdout.buffer.flush()
    except RegionError as error:
        emit_error(error.code, str(error))
        return 1
    except MemoryError:
        emit_error("requires_capacity", "The original PDF region exceeded the configured renderer memory limit.")
        return 1
    except ImportError:
        emit_error("unavailable", "The pinned source PDF region renderer is unavailable.")
        return 1
    except Exception as error:
        native_message = str(error).lower()
        if "malloc" in native_message or "cannot allocate" in native_message or "out of memory" in native_message:
            emit_error("requires_capacity", "The original PDF region exceeded the configured renderer memory limit.")
        else:
            emit_error("invalid_pdf", "The authorized PDF source or bounded region could not be rendered.")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
