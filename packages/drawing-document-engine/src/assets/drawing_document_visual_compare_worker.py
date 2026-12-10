"""Bounded aligned PDF raster comparison. Original PDF bytes are never written.

Native geometry comparison remains independent. These are changes at an explicit
render resolution/tolerance, not inferred components or engineering quantities.
"""
from __future__ import annotations

import gc
import hashlib
import importlib.util
import io
import json
import math
from pathlib import Path
import sys
import struct

_spec = importlib.util.spec_from_file_location("drawing_visual_base", Path(__file__).with_name("drawing_document_worker.py"))
base = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(base)
MAX_INPUT = 32 * 1024 * 1024
MAX_EDGE = 1280
MAX_REGIONS = 128


def native_scale(value):
    encoded = struct.pack(">f", value)
    result = struct.unpack(">f", encoded)[0]
    if result > value:
        result = struct.unpack(">f", struct.pack(">I", struct.unpack(">I", encoded)[0] - 1))[0]
    return result


def reject(code, message):
    raise ValueError((code, message))


def frame_equal(actual, expected):
    return actual == expected


def _native_raster_bounds(page, clip, matrix):
    # Match MuPDF's clip intersection, Float32 transform and integer outer
    # envelope before allocating a pixmap. page.rect is already the displayed
    # canonical frame, including stored rotation; do not rotate it again.
    return ((clip & page.rect) * matrix).irect


def validate(request, content, *, density_limit=4):
    if request.get("operation") != "compare_visual" or request.get("pairingConfirmed") is not True:
        reject("alignment_required", "Visual comparison requires an explicitly confirmed sheet pair and alignment.")
    sources = request.get("sources")
    if not isinstance(sources, list) or len(sources) != 2:
        reject("invalid_request", "Exactly two source-bound PDF pages are required.")
    size = 0
    for source in sources:
        if not isinstance(source, dict):
            reject("invalid_request", "Invalid comparison source.")
        length = source.get("sizeBytes")
        page = source.get("pageNumber")
        if type(length) is not int or not 1 <= length <= MAX_INPUT or type(page) is not int or not 1 <= page <= 500:
            reject("invalid_request", "Invalid comparison source length or page.")
        raw = content[size:size + length]
        if b"%PDF-" not in raw[:1024] or hashlib.sha256(raw).hexdigest() != source.get("sourceSha256"):
            reject("source_changed", "The comparison input does not match its authorized PDF source seal.")
        size += length
    if len(content) != size or size > MAX_INPUT:
        reject("input_limit_exceeded", "The two comparison PDFs must fit the fixed 32 MiB combined input budget.")
    matrix = request.get("matrix")
    if not isinstance(matrix, list) or len(matrix) != 6 or any(type(x) not in (int, float) or not math.isfinite(x) for x in matrix):
        reject("invalid_alignment", "Invalid source alignment matrix.")
    if any(abs(x) > 1000 for x in matrix[:4]) or any(abs(x) > 1_000_000 for x in matrix[4:]):
        reject("invalid_alignment", "Alignment coefficients exceed their fixed bounds.")
    if abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]) < 1e-8:
        reject("invalid_alignment", "The source alignment is singular.")
    for key, default, low, high in (("pixelTolerance", 16, 0, 64), ("registrationTolerancePixels", 1, 0, 2), ("minRegionPixels", 4, 1, 1024)):
        value = request.get(key, default)
        if type(value) is not int or not low <= value <= high:
            reject("invalid_request", "Invalid bounded comparison pixel policy.")
    if not isinstance(request.get("excludedBounds", []), list) or len(request.get("excludedBounds", [])) > 8:
        reject("invalid_request", "Too many excluded regions.")
    if "pixelsPerPagePoint" in request:
        density = request["pixelsPerPagePoint"]
        if type(density) not in (int, float) or not 0 < density <= density_limit or not math.isfinite(density):
            reject("invalid_request", "Fixed comparison density must be a finite number greater than zero and at most 4." if density_limit == 4 else "Display density must be a finite number greater than zero and at most 32.")
        if native_scale(density) <= 0:
            reject("fixed_sampling_limit", "Fixed comparison density is too small for the native renderer.")


def _png(image):
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


def _rgb_distance(a, b):
    from PIL import ImageChops
    r, g, blue = ImageChops.difference(a, b).split()
    return ImageChops.lighter(ImageChops.lighter(r, g), blue)


def _unmatched(a, b, radius, tolerance):
    from PIL import Image, ImageChops
    distance = _rgb_distance(a, b)
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            if dx == 0 and dy == 0:
                continue
            shifted = b.transform(b.size, Image.Transform.AFFINE, (1, 0, dx, 0, 1, dy),
                                  resample=Image.Resampling.NEAREST, fillcolor=(255, 255, 255))
            distance = ImageChops.darker(distance, _rgb_distance(a, shifted))
    # White page background must not become a removed/added "ink" pixel.
    r, g, blue = a.split()
    ink = ImageChops.invert(ImageChops.darker(ImageChops.darker(r, g), blue)).point(lambda x: 255 if x > tolerance else 0)
    return ImageChops.multiply(distance.point(lambda x: 255 if x > tolerance else 0), ink)


def diff_images(primary, secondary, comparable, request, world, *, collect_statistics=True):
    from PIL import Image, ImageChops
    tolerance = request.get("pixelTolerance", 16)
    radius = request.get("registrationTolerancePixels", 1)
    removed = ImageChops.multiply(_unmatched(primary, secondary, radius, tolerance), comparable)
    added = ImageChops.multiply(_unmatched(secondary, primary, radius, tolerance), comparable)
    # Display tiles keep the same masks and colored pixels; only formal
    # comparisons need region clustering and numerical change statistics.
    if collect_statistics:
        changed = ImageChops.lighter(removed, added)
        tiles, tile = {}, 16
        for y in range(0, changed.height, tile):
            for x in range(0, changed.width, tile):
                box = (x, y, min(x + tile, changed.width), min(y + tile, changed.height))
                if changed.crop(box).getbbox() is not None:
                    tiles[(x // tile, y // tile)] = (sum(removed.crop(box).histogram()[1:]), sum(added.crop(box).histogram()[1:]))
        regions = []
        min_pixels = request.get("minRegionPixels", 4)
        suppressed_pixels = 0
        while tiles:
            start = next(iter(tiles))
            pending, members, old_count, new_count = [start], [], 0, 0
            while pending:
                x, y = pending.pop()
                value = tiles.pop((x, y), None)
                if value is None:
                    continue
                members.append((x, y)); old_count += value[0]; new_count += value[1]
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if (x + dx, y + dy) in tiles:
                            pending.append((x + dx, y + dy))
            if old_count + new_count < min_pixels:
                suppressed_pixels += old_count + new_count
                continue
            left, top = min(x for x, _ in members) * tile, min(y for _, y in members) * tile
            right, bottom = min(changed.width, (max(x for x, _ in members) + 1) * tile), min(changed.height, (max(y for _, y in members) + 1) * tile)
            x0, y1, scale = world
            regions.append({"bounds": [base.number(x0 + left / scale), base.number(y1 - bottom / scale),
                                        base.number(x0 + right / scale), base.number(y1 - top / scale)],
                            "pixelBounds": [left, top, right, bottom], "removedPixels": old_count, "addedPixels": new_count,
                            "status": "changed_pixels" if old_count and new_count else "removed_ink" if old_count else "added_ink",
                            "quantityEligible": False, "requiresHumanReview": True})
        regions.sort(key=lambda r: (-(r["removedPixels"] + r["addedPixels"]), r["pixelBounds"][1], r["pixelBounds"][0]))
        for index, region in enumerate(regions):
            region["id"] = f"visual-region-{index + 1}"
    overlay = primary.convert("L").convert("RGB")
    # Light base keeps deleted red / added green / overlapping modifications purple legible.
    overlay = Image.blend(overlay, Image.new("RGB", overlay.size, "white"), 0.65)
    overlay.paste((210, 30, 45), mask=removed)
    overlay.paste((0, 135, 70), mask=added)
    overlap = ImageChops.multiply(removed, added)
    overlay.paste((140, 45, 160), mask=overlap)
    return ({"regions": regions[:MAX_REGIONS], "regionCount": len(regions), "regionsTruncated": len(regions) > MAX_REGIONS,
            "removedPixels": sum(removed.histogram()[1:]), "addedPixels": sum(added.histogram()[1:]),
            "changedPixels": sum(changed.histogram()[1:]), "suppressedSmallRegionPixels": suppressed_pixels} if collect_statistics else {}), overlay


def compare(content, request, *, density_limit=4, display_only=False):
    # The ordinary formal entry never supplies these server-only keywords.
    validate(request, content, density_limit=density_limit)
    import pymupdf as fitz
    import PIL
    from PIL import Image, ImageDraw, ImageFilter
    if fitz.VersionBind != "1.27.2.3":
        reject("renderer_unavailable", "Visual comparison requires the pinned PDF renderer.")
    if PIL.__version__ != "12.3.0":
        reject("renderer_unavailable", "Visual comparison requires the pinned Pillow image runtime.")
    documents, pages, frames = [], [], []
    try:
        offset = 0
        for source in request["sources"]:
            document = fitz.open(stream=content[offset:offset + source["sizeBytes"]], filetype="pdf")
            documents.append(document); offset += source["sizeBytes"]
            if document.needs_pass or not 1 <= document.page_count <= 500 or source["pageNumber"] > document.page_count:
                reject("invalid_pdf", "The selected comparison PDF is encrypted or has an unsupported page directory.")
            page = document.load_page(source["pageNumber"] - 1)
            actual = base.frame(page, source["pageNumber"])
            if not frame_equal(actual, source.get("expectedFrame")):
                reject("frame_changed", "A comparison page differs from its sealed canonical frame.")
            pages.append(page); frames.append(actual)
        a, b, c, d, e, f = request["matrix"]
        det = a * d - b * c
        inverse = [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
        roi = request.get("bounds", [0, 0, frames[0]["width"], frames[0]["height"]])
        def valid_roi(value):
            return isinstance(value, list) and len(value) == 4 and all(type(n) in (int, float) and math.isfinite(n) for n in value) and 0 <= value[0] < value[2] <= frames[0]["width"] and 0 <= value[1] < value[3] <= frames[0]["height"]
        if not valid_roi(roi) or any(not valid_roi(x) for x in request.get("excludedBounds", [])):
            reject("invalid_roi", "Comparison regions must lie inside the primary canonical page.")
        ia, ib, ic, id_, ie, iff = inverse
        source_points = [(ia * x + ic * y + ie, ib * x + id_ * y + iff) for x in (roi[0], roi[2]) for y in (roi[1], roi[3])]
        source_roi = [max(0, min(x for x, _ in source_points)), max(0, min(y for _, y in source_points)),
                      min(frames[1]["width"], max(x for x, _ in source_points)), min(frames[1]["height"], max(y for _, y in source_points))]
        if source_roi[0] >= source_roi[2] or source_roi[1] >= source_roi[3]:
            reject("no_overlap", "The selected PDF regions have no overlapping aligned page domain.")
        # Largest singular value chooses enough source samples before affine resampling.
        trace = a * a + b * b + c * c + d * d
        norm = math.sqrt((trace + math.sqrt(max(0, trace * trace - 4 * det * det))) / 2)
        # A local region receives its own higher resolution without rasterizing
        # the entire engineering sheet at that resolution. Reserve edge padding.
        scale = native_scale(min(density_limit, (MAX_EDGE - 8) / max(roi[2] - roi[0], roi[3] - roi[1]),
                    (MAX_EDGE - 8) / (max(source_roi[2] - source_roi[0], source_roi[3] - source_roi[1]) * norm)))
        if not math.isfinite(scale) or scale <= 0:
            reject("invalid_alignment", "The aligned page cannot fit the fixed raster budget.")
        if "pixelsPerPagePoint" in request:
            # Lock only the primary target grid. Reject the original requested
            # value above the existing auto ceiling, rather than clamping it.
            if request["pixelsPerPagePoint"] > scale:
                reject("fixed_sampling_limit", "Fixed comparison density exceeds the aligned page's safe raster limit.")
            scale = native_scale(request["pixelsPerPagePoint"])
        unpadded_source_roi = source_roi
        primary_clip = fitz.Rect(roi[0], frames[0]["height"] - roi[3], roi[2], frames[0]["height"] - roi[1])
        for attempt in range(5):
            source_scale = native_scale(scale * norm)
            if not math.isfinite(source_scale) or source_scale <= 0:
                if "pixelsPerPagePoint" in request:
                    reject("fixed_sampling_limit", "Fixed comparison source sampling is too small for the native renderer.")
                reject("invalid_alignment", "The aligned page cannot fit the fixed raster budget.")
            padding = 4 / source_scale
            source_roi = [max(0, unpadded_source_roi[0] - padding), max(0, unpadded_source_roi[1] - padding),
                          min(frames[1]["width"], unpadded_source_roi[2] + padding), min(frames[1]["height"], unpadded_source_roi[3] + padding)]
            secondary_clip = fitz.Rect(source_roi[0], frames[1]["height"] - source_roi[3], source_roi[2], frames[1]["height"] - source_roi[1])
            primary_matrix, secondary_matrix = fitz.Matrix(scale, scale), fitz.Matrix(source_scale, source_scale)
            raster_bounds = [_native_raster_bounds(pages[0], primary_clip, primary_matrix),
                             _native_raster_bounds(pages[1], secondary_clip, secondary_matrix)]
            if all(1 <= r.width <= MAX_EDGE and 1 <= r.height <= MAX_EDGE for r in raster_bounds):
                break
            if "pixelsPerPagePoint" in request:
                reject("fixed_sampling_limit", "Fixed comparison density exceeds the aligned page's safe raster limit.")
            if attempt == 4 or any(r.width < 1 or r.height < 1 for r in raster_bounds):
                reject("render_limit", "The aligned source region exceeds its fixed raster dimensions.")
            # Only a predicted overflow changes automatic sampling. Keep normal
            # automatic bytes identical, and leave two pixels for native outer
            # rounding while recomputing source padding at the new scale. Each
            # of the four retries lowers density by at most one percent.
            ratio = max(0.99, (MAX_EDGE - 2) / max(max(r.width, r.height) for r in raster_bounds))
            scale = native_scale(scale * ratio)
            if not math.isfinite(scale) or scale <= 0:
                reject("invalid_alignment", "The aligned page cannot fit the fixed raster budget.")
        pixmaps = [pages[0].get_pixmap(matrix=primary_matrix, colorspace=fitz.csRGB, alpha=False, clip=primary_clip),
                   pages[1].get_pixmap(matrix=secondary_matrix, colorspace=fitz.csRGB, alpha=False, clip=secondary_clip)]
        if any(not 1 <= p.width <= MAX_EDGE or not 1 <= p.height <= MAX_EDGE for p in pixmaps):
            reject("render_limit", "The aligned source region exceeds its fixed raster dimensions.")
        images = [Image.frombytes("RGB", (p.width, p.height), p.samples) for p in pixmaps]
        p, q = pixmaps
        crop = (max(0, math.floor(roi[0] * scale) - p.x), max(0, math.floor((frames[0]["height"] - roi[3]) * scale) - p.y),
                min(p.width, math.ceil(roi[2] * scale) - p.x), min(p.height, math.ceil((frames[0]["height"] - roi[1]) * scale) - p.y))
        if crop[0] >= crop[2] or crop[1] >= crop[3]:
            reject("invalid_roi", "The comparison region has no pixels at the fixed render resolution.")
        primary = images[0].crop(crop)
        x0, y1 = (crop[0] + p.x) / scale, frames[0]["height"] - (crop[1] + p.y) / scale
        affine = (source_scale * ia / scale, -source_scale * ic / scale, source_scale * (ia * x0 + ic * y1 + ie) - q.x,
                  -source_scale * ib / scale, source_scale * id_ / scale, source_scale * (frames[1]["height"] - ib * x0 - id_ * y1 - iff) - q.y)
        secondary = images[1].transform(primary.size, Image.Transform.AFFINE, affine, resample=Image.Resampling.BILINEAR, fillcolor=(255, 255, 255))
        comparable = Image.new("L", images[1].size, 255).transform(primary.size, Image.Transform.AFFINE, affine,
                      resample=Image.Resampling.NEAREST, fillcolor=0)
        radius = request.get("registrationTolerancePixels", 1)
        if radius:
            comparable = comparable.filter(ImageFilter.MinFilter(2 * radius + 1))
        draw = ImageDraw.Draw(comparable)
        for left, bottom, right, top in request.get("excludedBounds", []):
            draw.rectangle((math.floor((left - x0) * scale), math.floor((y1 - top) * scale),
                            math.ceil((right - x0) * scale) - 1, math.ceil((y1 - bottom) * scale) - 1), fill=0)
        if comparable.getbbox() is None:
            reject("no_overlap", "No aligned comparable pixels remain in the selected page region.")
        # Release native source raster/sample copies before distance-neighbour work.
        images = pixmaps = p = q = draw = None
        gc.collect(); fitz.TOOLS.store_shrink(100)
        differences, overlay = diff_images(primary, secondary, comparable, request, (x0, y1, scale),
                                           collect_statistics=not display_only)
        binaries = [_png(image) for image in (primary, secondary, overlay)]
        if sum(map(len, binaries)) > 6 * 1024 * 1024:
            reject("output_limit", "The visual comparison exceeds its fixed PNG budget.")
        actual_bounds = [base.number(x0), base.number(y1 - primary.height / scale), base.number(x0 + primary.width / scale), base.number(y1)]
        result = {"ok": True, "schemaVersion": "drawing-document-visual-comparison.v1", "frames": frames,
                  "renderer": {"name": "pymupdf", "version": fitz.VersionBind, "imaging": "Pillow", "imagingVersion": PIL.__version__},
                  "matrix": request["matrix"], "bounds": actual_bounds, "requestedBounds": roi,
                  "pixelWidth": primary.width, "pixelHeight": primary.height, "pixelsPerPagePoint": scale,
                  "renderScope": "selected_region" if "bounds" in request else "page_overview",
                  "pixelTolerance": request.get("pixelTolerance", 16), "registrationTolerancePixels": radius,
                  **({} if display_only else {"comparablePixels": sum(comparable.histogram()[1:]),
                     "totalPixels": primary.width * primary.height, "completeAtRenderResolution": True, **differences}),
                  "quantityEligible": False, "requiresHumanReview": True,
                  "imageToPage": [1 / scale, 0, 0, -1 / scale, x0, y1],
                  "render": {"sizeBytes": sum(map(len, binaries)), "parts": [{"role": role, "sizeBytes": len(raw),
                       "sha256": hashlib.sha256(raw).hexdigest()} for role, raw in zip(("primary", "secondary_aligned", "difference"), binaries)]}}
        if "pixelsPerPagePoint" in request:
            result["requestedPixelsPerPagePoint"] = request["pixelsPerPagePoint"]
        return result, b"".join(binaries)
    finally:
        for document in documents:
            document.close()


def main():
    try:
        header = sys.stdin.buffer.readline(16385)
        if len(header) > 16384 or not header.endswith(b"\n"):
            reject("invalid_request", "Invalid bounded visual comparison request.")
        request = json.loads(header)
        base.apply_resource_limits(request)
        content = sys.stdin.buffer.read(MAX_INPUT + 1)
        result, images = compare(content, request)
        result["resourceUsage"] = base.resource_usage()
        encoded = json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if len(encoded) > 128 * 1024:
            reject("output_limit", "Visual difference metadata exceeds its fixed byte budget.")
        sys.stdout.buffer.write(encoded + b"\n" + images)
    except MemoryError:
        base.fail("requires_capacity", "The aligned visual comparison exceeded the configured memory budget.")
    except ValueError as error:
        if error.args and isinstance(error.args[0], tuple):
            base.fail(*error.args[0])
        base.fail("invalid_pdf", "The visual comparison request or PDF is invalid.")
    except Exception:
        base.fail("invalid_pdf", "The PDF comparison could not be rendered safely.")


if __name__ == "__main__":
    main()
