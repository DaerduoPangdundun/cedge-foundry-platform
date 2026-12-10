"""Bounded PDF evidence/render worker. Binary input and PNG output never enter JSON.

Page extraction coordinates are unrotated in PyMuPDF. Apply rotation_matrix once,
then flip y to the shared drawing viewer's y-up world coordinate system.
Reference: https://pymupdf.readthedocs.io/en/latest/page.html
"""
import json
import math
import sys
import gc

MAX_INPUT_BYTES = 32 * 1024 * 1024
MAX_PAGES = 500
MAX_IMAGE_BYTES = 6 * 1024 * 1024
MAX_PIXELS = 4_000_000
MAX_EDGE = 2600
EXPECTED_PYMUPDF_VERSION = "1.27.2.3"


def apply_resource_limits(request):
    limit_mib = request.get("runtimeMemoryLimitMiB", 192)
    if isinstance(limit_mib, bool) or not isinstance(limit_mib, int) or not 128 <= limit_mib <= 512:
        fail("invalid_request", "The server renderer memory limit is invalid.")
    try:
        import resource
        resource.setrlimit(resource.RLIMIT_AS, (limit_mib * 1024 * 1024, limit_mib * 1024 * 1024))
        resource.setrlimit(resource.RLIMIT_CPU, (18, 20))
    except ImportError:
        pass  # Windows has no POSIX resource limits; input/output/time limits still apply.




def _linux_current_exec_status():
    # Fixed current-exec memory-map evidence; lifetime getrusage survives exec.
    try:
        with open("/proc/self/status", "rb") as stream:
            raw = stream.read(16 * 1024 + 1)
        if len(raw) > 16 * 1024:
            raise ValueError("proc status exceeded its fixed bound")
        return raw.decode("ascii")
    except (OSError, UnicodeError, ValueError):
        fail("renderer_unavailable", "The native worker current-exec memory peak cannot be verified safely.")


def linux_current_exec_peak_rss():
    import re
    status = _linux_current_exec_status()
    lines = [line for line in status.splitlines() if line.startswith("VmHWM:")]
    if len(lines) != 1:
        fail("renderer_unavailable", "The native worker current-exec memory peak cannot be verified safely.")
    match = re.fullmatch(r"VmHWM:\s+([1-9][0-9]*)\s+kB", lines[0])
    if match is None:
        fail("renderer_unavailable", "The native worker current-exec memory peak cannot be verified safely.")
    return int(match.group(1))


def resource_usage():
    try:
        import resource
        usage = resource.getrusage(resource.RUSAGE_SELF)
        return {"peakRssKiB": linux_current_exec_peak_rss() if sys.platform == "linux" else int(usage.ru_maxrss), "cpuSeconds": round(usage.ru_utime + usage.ru_stime, 6), "protection": "posix_address_space_and_cpu"}
    except ImportError:
        return {"protection": "input_output_and_wall_time", "peakRssKiB": None}


def fail(code, message):
    sys.stdout.buffer.write(json.dumps({"ok": False, "code": code, "error": message}).encode("utf-8") + b"\n")
    sys.stdout.buffer.flush()
    raise SystemExit(1)


def number(value):
    result = round(float(value), 6)
    if not math.isfinite(result) or abs(result) > 1_000_000:
        fail("invalid_page_frame", "The PDF page coordinate range exceeds the supported limit.")
    return result


def frame(page, page_number):
    width, height = number(page.rect.width), number(page.rect.height)
    if width <= 0 or height <= 0 or width * height > 1_000_000_000:
        fail("invalid_page_frame", "The PDF page dimensions exceed the supported limit.")
    return {"coordinateSystem": "page-points-y-up", "pageNumber": page_number,
            "width": width, "height": height, "rotation": page.rotation,
            "cropBox": [number(n) for n in page.cropbox]}


def inspect(content, request, fitz):
    with fitz.open(stream=content, filetype="pdf") as document:
        if document.needs_pass:
            fail("requires_password", "This PDF requires a password; encrypted PDF input is not enabled.")
        if document.page_count < 1 or document.page_count > MAX_PAGES:
            fail("page_limit_exceeded", "The PDF must contain between 1 and 500 pages.")
        start = request.get("pageStart", 1)
        limit = request.get("pageLimit", 50)
        if start > document.page_count:
            fail("page_out_of_range", "The requested page directory is outside this PDF.")
        rotation = request.get("rotation", 0)
        result = {"ok": True, "document": {"format": "pdf", "pageCount": document.page_count,
                  "parser": "pymupdf", "parserVersion": fitz.VersionBind}, "pages": [],
                  "pageWindow": {"start": start, "limit": limit, "nextStart": None}}
        if request.get("operation", "inspect") == "inspect":
            stop = min(start + limit - 1, document.page_count)
            for page_number in range(start, stop + 1):
                page = document.load_page(page_number - 1)
                original_rotation = page.rotation
                page.set_rotation((original_rotation + rotation) % 360)
                result["pages"].append({**frame(page, page_number), "originalRotation": original_rotation})
            result["pageWindow"]["nextStart"] = stop + 1 if stop < document.page_count else None
            return result, b""
        page_number = request.get("pageNumber", 1)
        if page_number > document.page_count:
            fail("page_out_of_range", "The requested page is outside this PDF.")
        page = document.load_page(page_number - 1)
        original_rotation = page.rotation
        page.set_rotation((original_rotation + rotation) % 360)
        page_frame = frame(page, page_number)
        height = page_frame["height"]
        page_rotation_matrix = page.rotation_matrix

        def xy(point):
            p = fitz.Point(point) * page_rotation_matrix
            return [number(p.x), number(height - p.y)]

        def bounds(rectangle):
            r = fitz.Rect(rectangle) * page_rotation_matrix
            return [number(r.x0), number(height - r.y1), number(r.x1), number(height - r.y0)]

        # The shared viewer uses the rendered page's frame, including its crop.
        texts = []
        remaining_chars = 12000
        # Text evidence must not ask MuPDF to decode/preserve raster images.
        raw_blocks = page.get_text("blocks", flags=fitz.TEXTFLAGS_BLOCKS & ~fitz.TEXT_PRESERVE_IMAGES, sort=True)
        text_block_count = 0
        for block in raw_blocks:
            if len(block) < 7 or block[6] != 0 or not str(block[4]).strip():
                continue
            text_block_count += 1
            if len(texts) >= 128 or remaining_chars <= 0:
                continue
            text = str(block[4]).strip()[:remaining_chars]
            remaining_chars -= len(text)
            texts.append({"id": f"page-{page_number}-text-{text_block_count}", "text": text,
                          "bounds": bounds(block[:4]), "origin": "digital_text"})
        # The pinned PyMuPDF callback releases each source path after delivery,
        # instead of constructing a complete 40k-path Python list. Preserve its
        # adjacent fill/stroke merge rule while retaining only one pending path.
        # https://github.com/pymupdf/PyMuPDF/blob/1.27.2.3/src/extra.i
        vectors = []
        segment_budget = 512
        path_count = 0
        pending_path = None
        callback_error = None

        def retain_path(drawing):
            nonlocal path_count, segment_budget
            path_count += 1
            if len(vectors) >= 128:
                return
            items = []
            for item in drawing.get("items", [])[:16]:
                if segment_budget <= 0:
                    break
                if item[0] == "l":
                    shape = {"kind": "line", "points": [xy(item[1]), xy(item[2])]}
                elif item[0] == "c":
                    shape = {"kind": "bezier", "points": [xy(p) for p in item[1:5]]}
                elif item[0] == "re":
                    # Match get_drawings' normalization of signed PDF rectangles.
                    r = fitz.Rect(item[1]).normalize()
                    shape = {"kind": "rectangle", "points": [xy(r.tl), xy(r.tr), xy(r.br), xy(r.bl)]}
                elif item[0] == "qu":
                    q = fitz.Quad(item[1])
                    shape = {"kind": "quadrilateral", "points": [xy(q.ul), xy(q.ur), xy(q.lr), xy(q.ll)]}
                else:
                    continue
                items.append(shape)
                segment_budget -= 1
            vectors.append({"id": f"page-{page_number}-path-{path_count}", "bounds": bounds(drawing["rect"]),
                            "items": items, "itemCount": len(drawing.get("items", [])),
                            "itemsTruncated": len(items) < len(drawing.get("items", [])),
                            "quantityEligible": False, "origin": "digital_vector"})
        def collect_path(drawing):
            nonlocal pending_path, callback_error
            if callback_error is not None:
                return
            try:
                if pending_path is not None:
                    if pending_path.get("type") == "f" and drawing.get("type") == "s" and pending_path.get("items") == drawing.get("items"):
                        for key, value in drawing.items():
                            if key not in pending_path:
                                pending_path[key] = value
                        pending_path["type"] = "fs"
                        return
                    retain_path(pending_path)
                pending_path = drawing
            except BaseException as error:
                # The native callback clears exceptions; rethrow after traversal.
                callback_error = error

        page.get_cdrawings(callback=collect_path)
        if callback_error is not None:
            raise callback_error
        if pending_path is not None:
            retain_path(pending_path)
        pending_path = None
        image_count = len(page.get_image_info(hashes=False, xrefs=False))
        has_digital = text_block_count > 0 or path_count > 0
        kind = "mixed" if has_digital and image_count else "digital" if has_digital else "scanned" if image_count else "empty"
        outlined_text_possible = text_block_count == 0 and path_count > 0
        needs_ocr = image_count > 0 or outlined_text_possible
        ocr_reason = ("This page has vector content but no extractable digital text; text may be outlined. "
                      if outlined_text_possible else "This page contains raster content. " if image_count else "")
        page_result = {**page_frame, "originalRotation": original_rotation, "kind": kind,
                       "textEvidence": texts, "vectorEvidence": vectors,
                       "evidenceCoverage": {"textBlockCount": text_block_count, "pathCount": path_count,
                         "imageCount": image_count, "textTruncated": len(texts) < text_block_count or remaining_chars == 0,
                         "vectorsTruncated": len(vectors) < path_count or any(v["itemsTruncated"] for v in vectors),
                         "textExtraction": "bounded_source_sample", "semanticCoverage": "unavailable"},
                       "ocr": {"available": False, "status": "requires_ocr" if needs_ocr else "not_required",
                         "reason": ocr_reason + "No OCR or vision model is connected to this project-document capability."},
                       "quantityEligible": False, "requiresHumanReview": True}
        # Do not retain complete native/Python extraction trees while rasterizing.
        raw_blocks = block = None
        gc.collect()
        fitz.TOOLS.store_shrink(100)
        scale = min(2.0, MAX_EDGE / max(page.rect.width, page.rect.height),
                    math.sqrt(MAX_PIXELS / (page.rect.width * page.rect.height)))
        pixmap = page.get_pixmap(matrix=fitz.Matrix(scale, scale), colorspace=fitz.csRGB, alpha=False)
        png = pixmap.tobytes("png")
        if len(png) > MAX_IMAGE_BYTES:
            fail("preview_limit_exceeded", "The rendered page image exceeds the supported preview limit.")
        result["page"] = page_result
        result["render"] = {"mediaType": "image/png", "pixelWidth": pixmap.width, "pixelHeight": pixmap.height,
                            "sizeBytes": len(png)}
        return result, png


def main():
    header = sys.stdin.buffer.readline(8193)
    if not header.endswith(b"\n") or len(header) > 8192:
        fail("invalid_request", "The document worker request is invalid.")
    try:
        request = json.loads(header)
    except (ValueError, UnicodeDecodeError):
        fail("invalid_request", "The document worker request is invalid.")
    if request.get("operation", "inspect") not in ("inspect", "page") or request.get("rotation", 0) not in (0, 90, 180, 270):
        fail("invalid_request", "The document worker operation or rotation is invalid.")
    for name, fallback, maximum in (("pageNumber", 1, 500), ("pageStart", 1, 500), ("pageLimit", 50, 50)):
        value = request.get(name, fallback)
        if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= maximum:
            fail("invalid_request", "The document worker page selector is invalid.")
    apply_resource_limits(request)
    content = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
    if len(content) > MAX_INPUT_BYTES:
        fail("input_limit_exceeded", "The PDF exceeds the 32 MiB document-processing limit.")
    if b"%PDF-" not in content[:1024]:
        fail("invalid_pdf", "The selected file is not a PDF document.")
    try:
        import pymupdf as fitz
    except ImportError:
        fail("renderer_unavailable", "The project PDF renderer is unavailable; install the drawing-document capability requirements.")
    if getattr(fitz, "VersionBind", None) != EXPECTED_PYMUPDF_VERSION:
        fail("renderer_unavailable", "The PDF parser differs from the fixed engine bundle.")
    try:
        result, png = inspect(content, request, fitz)
    except SystemExit:
        raise
    except MemoryError:
        fail("requires_capacity", "The selected PDF exceeded the configured renderer memory limit; use a smaller source or increase both the document-renderer memory budget and application memory capacity.")
    except Exception:
        fail("invalid_pdf", "The PDF could not be parsed or rendered safely.")
    result["resourceUsage"] = resource_usage()
    encoded = json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(encoded) > 256 * 1024:
        fail("evidence_limit_exceeded", "The selected page evidence exceeds the supported result limit.")
    sys.stdout.buffer.write(encoded)
    sys.stdout.buffer.write(b"\n")
    sys.stdout.buffer.write(png)
    sys.stdout.buffer.flush()


if __name__ == "__main__":
    try:
        main()
    except MemoryError:
        fail("requires_capacity", "The selected PDF exceeded the configured renderer memory limit; use a smaller source or increase both the document-renderer memory budget and application memory capacity.")
