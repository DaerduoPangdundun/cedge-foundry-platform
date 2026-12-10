"""At most two display-only tiles, one source read and one display list at a time.

The API supervisor must retain its original 20-second/real-close boundary. This
entry does not accept source paths, formal comparison requests or budget raises.
"""
from __future__ import annotations

import gc
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import re
import sys
import time

_spec = importlib.util.spec_from_file_location(
    "drawing_batch_display_core", Path(__file__).with_name("drawing_document_visual_compare_worker.py"))
core = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(core)

MAX_TILES = 2
MAX_IMAGE_BYTES = 6 * 1024 * 1024
MAX_HEADER_BYTES = 16384
MAX_WALL_SECONDS = 20
ROLES = ("primary", "secondary_aligned", "difference")


def _finite(value):
    if type(value) not in (int, float):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


def _box(value):
    return (type(value) is list and len(value) == 4 and all(_finite(n) for n in value)
            and value[0] < value[2] and value[1] < value[3])


def _keys(value, names):
    if type(value) is not dict or set(value) != set(names):
        core.reject("invalid_request", "Invalid bounded comparison batch fields.")


def _parse_request(value):
    _keys(value, ("operation", "pairingConfirmed", "sources", "matrix", "tiles", "excludedBounds",
                  "pixelTolerance", "registrationTolerancePixels", "minRegionPixels", "runtimeMemoryLimitMiB"))
    if value["operation"] != "comparison_region_batch_display" or value["pairingConfirmed"] is not True:
        core.reject("invalid_request", "This fixed entry accepts only paired comparison display batches.")
    if type(value["runtimeMemoryLimitMiB"]) is not int or not 128 <= value["runtimeMemoryLimitMiB"] <= 192:
        core.reject("invalid_request", "The display batch cannot raise the fixed renderer memory budget.")
    sources = value["sources"]
    if type(sources) is not list or len(sources) != 2:
        core.reject("invalid_request", "Exactly two sealed comparison sources are required.")
    copied_sources = []
    frame_keys = ("coordinateSystem", "pageNumber", "width", "height", "rotation", "cropBox")
    for source in sources:
        _keys(source, ("sourceSha256", "sizeBytes", "pageNumber", "expectedFrame"))
        frame = source["expectedFrame"]
        _keys(frame, frame_keys)
        if (type(source["sourceSha256"]) is not str or re.fullmatch(r"[a-f0-9]{64}", source["sourceSha256"]) is None
                or type(source["sizeBytes"]) is not int or not 1 <= source["sizeBytes"] <= core.MAX_INPUT
                or type(source["pageNumber"]) is not int or not 1 <= source["pageNumber"] <= 500
                or frame["coordinateSystem"] != "page-points-y-up" or type(frame["pageNumber"]) is not int
                or frame["pageNumber"] != source["pageNumber"] or type(frame["rotation"]) is not int
                or frame["rotation"] not in (0, 90, 180, 270)
                or not all(_finite(frame[n]) and 0 < frame[n] <= 1_000_000 for n in ("width", "height"))
                or not _box(frame["cropBox"])):
            core.reject("invalid_request", "Invalid sealed comparison source or canonical frame.")
        copied_sources.append({**source, "expectedFrame": {**frame, "cropBox": list(frame["cropBox"])}})
    if sum(source["sizeBytes"] for source in copied_sources) > core.MAX_INPUT:
        core.reject("input_limit_exceeded", "The two comparison PDFs must fit the fixed input budget.")
    tiles = value["tiles"]
    if type(tiles) is not list or not 1 <= len(tiles) <= MAX_TILES:
        core.reject("invalid_request", "A comparison display batch contains one or two tiles.")
    copied_tiles = []
    for tile in tiles:
        _keys(tile, ("bounds", "pixelsPerPagePoint"))
        if (not _box(tile["bounds"]) or not _finite(tile["pixelsPerPagePoint"])
                or not 0 < tile["pixelsPerPagePoint"] <= 32
                or copied_tiles and tile["pixelsPerPagePoint"] != copied_tiles[0]["pixelsPerPagePoint"]
                or any(tile["bounds"] == previous["bounds"] for previous in copied_tiles)):
            core.reject("invalid_request", "Batch tiles require distinct regions at one fixed display density.")
        copied_tiles.append({"bounds": list(tile["bounds"]), "pixelsPerPagePoint": tile["pixelsPerPagePoint"]})
    if type(value["matrix"]) is not list or len(value["matrix"]) != 6 or not all(_finite(n) for n in value["matrix"]):
        core.reject("invalid_alignment", "Invalid source alignment matrix.")
    if type(value["excludedBounds"]) is not list or len(value["excludedBounds"]) > 8 or not all(_box(b) for b in value["excludedBounds"]):
        core.reject("invalid_request", "Invalid excluded comparison regions.")
    for name, low, high in (("pixelTolerance", 0, 64), ("registrationTolerancePixels", 0, 2), ("minRegionPixels", 1, 1024)):
        if type(value[name]) is not int or not low <= value[name] <= high:
            core.reject("invalid_request", "Invalid bounded comparison pixel policy.")
    return {**value, "sources": copied_sources, "tiles": copied_tiles, "matrix": list(value["matrix"]),
            "excludedBounds": [list(b) for b in value["excludedBounds"]]}


def _single(request, tile):
    return {key: value for key, value in {**request, **tile, "operation": "compare_visual"}.items() if key != "tiles"}


def _deadline(limit):
    # Boundary checks supplement, rather than replace, the API hard deadline.
    if time.monotonic() >= limit:
        core.reject("requires_capacity", "The display batch exceeded its fixed total wall budget.")


def _tile_plan(request, pages, frames, fitz):
    # Preserve the original per-tile F32/clip/outer-envelope calculations.
    a, b, c, d, e, f = request["matrix"]
    det = a * d - b * c
    inverse = [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
    roi = request["bounds"]
    def valid_roi(value):
        return (type(value) is list and len(value) == 4 and all(_finite(n) for n in value)
                and 0 <= value[0] < value[2] <= frames[0]["width"]
                and 0 <= value[1] < value[3] <= frames[0]["height"])
    if not valid_roi(roi) or any(not valid_roi(x) for x in request["excludedBounds"]):
        core.reject("invalid_roi", "Comparison regions must lie inside the primary canonical page.")
    ia, ib, ic, id_, ie, iff = inverse
    points = [(ia * x + ic * y + ie, ib * x + id_ * y + iff) for x in (roi[0], roi[2]) for y in (roi[1], roi[3])]
    source_roi = [max(0, min(x for x, _ in points)), max(0, min(y for _, y in points)),
                  min(frames[1]["width"], max(x for x, _ in points)), min(frames[1]["height"], max(y for _, y in points))]
    if source_roi[0] >= source_roi[2] or source_roi[1] >= source_roi[3]:
        core.reject("no_overlap", "The selected PDF regions have no overlapping aligned page domain.")
    trace = a * a + b * b + c * c + d * d
    norm = math.sqrt((trace + math.sqrt(max(0, trace * trace - 4 * det * det))) / 2)
    ceiling = core.native_scale(min(32, (core.MAX_EDGE - 8) / max(roi[2] - roi[0], roi[3] - roi[1]),
                                  (core.MAX_EDGE - 8) / (max(source_roi[2] - source_roi[0], source_roi[3] - source_roi[1]) * norm)))
    if not math.isfinite(ceiling) or ceiling <= 0 or request["pixelsPerPagePoint"] > ceiling:
        core.reject("fixed_sampling_limit", "Fixed comparison density exceeds the aligned page's safe raster limit.")
    scale = core.native_scale(request["pixelsPerPagePoint"])
    source_scale = core.native_scale(scale * norm)
    if not math.isfinite(source_scale) or source_scale <= 0:
        core.reject("fixed_sampling_limit", "Fixed comparison source sampling is too small for the native renderer.")
    padding = 4 / source_scale
    source_roi = [max(0, source_roi[0] - padding), max(0, source_roi[1] - padding),
                  min(frames[1]["width"], source_roi[2] + padding), min(frames[1]["height"], source_roi[3] + padding)]
    primary_clip = fitz.Rect(roi[0], frames[0]["height"] - roi[3], roi[2], frames[0]["height"] - roi[1])
    secondary_clip = fitz.Rect(source_roi[0], frames[1]["height"] - source_roi[3], source_roi[2], frames[1]["height"] - source_roi[1])
    primary_matrix, secondary_matrix = fitz.Matrix(scale, scale), fitz.Matrix(source_scale, source_scale)
    rasters = [core._native_raster_bounds(pages[0], primary_clip, primary_matrix),
               core._native_raster_bounds(pages[1], secondary_clip, secondary_matrix)]
    if any(not 1 <= r.width <= core.MAX_EDGE or not 1 <= r.height <= core.MAX_EDGE for r in rasters):
        core.reject("fixed_sampling_limit", "Fixed comparison density exceeds the aligned page's safe raster limit.")
    return {"request": request, "inverse": inverse, "scale": scale, "source_scale": source_scale,
            "primary_clip": primary_clip, "secondary_clip": secondary_clip,
            "primary_matrix": primary_matrix, "secondary_matrix": secondary_matrix}


def _primary(display_list, plan, frame, fitz, Image):
    pixmap = display_list.get_pixmap(matrix=plan["primary_matrix"], colorspace=fitz.csRGB, alpha=False, clip=plan["primary_clip"])
    image = None
    try:
        if not 1 <= pixmap.width <= core.MAX_EDGE or not 1 <= pixmap.height <= core.MAX_EDGE:
            core.reject("render_limit", "The aligned source region exceeds its fixed raster dimensions.")
        image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
        roi, scale = plan["request"]["bounds"], plan["scale"]
        crop = (max(0, math.floor(roi[0] * scale) - pixmap.x), max(0, math.floor((frame["height"] - roi[3]) * scale) - pixmap.y),
                min(pixmap.width, math.ceil(roi[2] * scale) - pixmap.x), min(pixmap.height, math.ceil((frame["height"] - roi[1]) * scale) - pixmap.y))
        if crop[0] >= crop[2] or crop[1] >= crop[3]:
            core.reject("invalid_roi", "The comparison region has no pixels at the fixed render resolution.")
        return {"image": image.crop(crop), "x0": (crop[0] + pixmap.x) / scale,
                "y1": frame["height"] - (crop[1] + pixmap.y) / scale}
    finally:
        if image is not None:
            image.close()
        pixmap = None


def _append_png(output, directory, parts, raw, role, tile_index):
    if len(output) + len(raw) > MAX_IMAGE_BYTES:
        core.reject("requires_capacity", "The complete display batch exceeds its fixed aggregate PNG budget.")
    seal = hashlib.sha256(raw).hexdigest()
    parts.append({"role": role, "sizeBytes": len(raw), "sha256": seal})
    directory.append({"tileIndex": tile_index, "role": role, "offset": len(output), "sizeBytes": len(raw), "sha256": seal})
    output.extend(raw)


def _finish_tile(display_list, plan, primary_item, frames, renderer, sources, output, tile_index, directory, fitz, Image, ImageDraw, ImageFilter, deadline):
    primary, x0, y1 = primary_item["image"], primary_item["x0"], primary_item["y1"]
    request, scale, source_scale = plan["request"], plan["scale"], plan["source_scale"]
    ia, ib, ic, id_, ie, iff = plan["inverse"]
    pixmap = display_list.get_pixmap(matrix=plan["secondary_matrix"], colorspace=fitz.csRGB, alpha=False, clip=plan["secondary_clip"])
    source_image = secondary = comparable = overlay = None
    try:
        if not 1 <= pixmap.width <= core.MAX_EDGE or not 1 <= pixmap.height <= core.MAX_EDGE:
            core.reject("render_limit", "The aligned source region exceeds its fixed raster dimensions.")
        source_image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
        affine = (source_scale * ia / scale, -source_scale * ic / scale, source_scale * (ia * x0 + ic * y1 + ie) - pixmap.x,
                  -source_scale * ib / scale, source_scale * id_ / scale, source_scale * (frames[1]["height"] - ib * x0 - id_ * y1 - iff) - pixmap.y)
        secondary = source_image.transform(primary.size, Image.Transform.AFFINE, affine, resample=Image.Resampling.BILINEAR, fillcolor=(255, 255, 255))
        comparable = Image.new("L", source_image.size, 255).transform(primary.size, Image.Transform.AFFINE, affine,
                                                                    resample=Image.Resampling.NEAREST, fillcolor=0)
        radius = request["registrationTolerancePixels"]
        if radius:
            previous = comparable
            comparable = previous.filter(ImageFilter.MinFilter(2 * radius + 1))
            previous.close()
        draw = ImageDraw.Draw(comparable)
        for left, bottom, right, top in request["excludedBounds"]:
            draw.rectangle((math.floor((left - x0) * scale), math.floor((y1 - top) * scale),
                            math.ceil((right - x0) * scale) - 1, math.ceil((y1 - bottom) * scale) - 1), fill=0)
        if comparable.getbbox() is None:
            core.reject("no_overlap", "No aligned comparable pixels remain in the selected page region.")
        draw = None
        source_image.close(); source_image = None; pixmap = None
        gc.collect(); fitz.TOOLS.store_shrink(100)
        _deadline(deadline)
        _, overlay = core.diff_images(primary, secondary, comparable, request, (x0, y1, scale), collect_statistics=False)
        parts, size = [], 0
        tile_offset = len(output)
        for role, image in zip(ROLES, (primary, secondary, overlay)):
            raw = core._png(image)
            _append_png(output, directory, parts, raw, role, tile_index)
            size += len(raw)
            raw = None
            _deadline(deadline)
        metadata = {"ok": True, "schemaVersion": "drawing-document-comparison-display.v1", "displayOnly": True,
                    "quantityEligible": False, "parentStatisticsUnchanged": True,
                    "sourceSha256s": [source["sourceSha256"] for source in sources], "frames": frames, "renderer": renderer,
                    "matrix": request["matrix"], "bounds": [core.base.number(x0), core.base.number(y1 - primary.height / scale),
                                                           core.base.number(x0 + primary.width / scale), core.base.number(y1)],
                    "requestedBounds": request["bounds"], "pixelWidth": primary.width, "pixelHeight": primary.height,
                    "pixelsPerPagePoint": scale, "requestedPixelsPerPagePoint": request["pixelsPerPagePoint"],
                    "pixelTolerance": request["pixelTolerance"], "registrationTolerancePixels": radius,
                    "imageToPage": [1 / scale, 0, 0, -1 / scale, x0, y1], "render": {"sizeBytes": size, "parts": parts}}
        return {"tileIndex": tile_index, "offset": tile_offset, "sizeBytes": size, "metadata": metadata}
    finally:
        for image in (source_image, secondary, comparable, overlay):
            if image is not None:
                image.close()
        pixmap = None


def compare_batch(content, value):
    request = _parse_request(value)
    singles = [_single(request, tile) for tile in request["tiles"]]
    # Shared hashes and common policy are strictly validated once, never by a
    # caller-provided validated flag. Remaining tile bounds are checked below.
    core.validate(singles[0], content, density_limit=32)
    import pymupdf as fitz
    import PIL
    from PIL import Image, ImageDraw, ImageFilter
    if fitz.VersionBind != "1.27.2.3" or PIL.__version__ != "12.3.0":
        core.reject("renderer_unavailable", "The display batch requires the pinned image runtimes.")
    documents, pages, frames, primaries = [], [], [], []
    display_list = None
    deadline = time.monotonic() + MAX_WALL_SECONDS
    try:
        offset = 0
        for source in request["sources"]:
            _deadline(deadline)
            document = fitz.open(stream=content[offset:offset + source["sizeBytes"]], filetype="pdf")
            documents.append(document); offset += source["sizeBytes"]
            if document.needs_pass or not 1 <= document.page_count <= 500 or source["pageNumber"] > document.page_count:
                core.reject("invalid_pdf", "The selected comparison PDF is encrypted or has an unsupported page directory.")
            page = document.load_page(source["pageNumber"] - 1)
            actual = core.base.frame(page, source["pageNumber"])
            if not core.frame_equal(actual, source["expectedFrame"]):
                core.reject("frame_changed", "A comparison page differs from its sealed canonical frame.")
            pages.append(page); frames.append(actual)
        plans = [_tile_plan(single, pages, frames, fitz) for single in singles]
        _deadline(deadline)
        display_list = pages[0].get_displaylist(annots=True)
        for plan in plans:
            _deadline(deadline)
            primaries.append(_primary(display_list, plan, frames[0], fitz, Image))
        # A's display list is released before B's is constructed. Never keep
        # two complete page display lists or two full secondary rasters alive.
        display_list = None
        gc.collect(); fitz.TOOLS.store_shrink(100)
        _deadline(deadline)
        display_list = pages[1].get_displaylist(annots=True)
        renderer = {"name": "pymupdf", "version": fitz.VersionBind, "imaging": "Pillow", "imagingVersion": PIL.__version__}
        output, directory, tiles = bytearray(), [], []
        for index, (plan, item) in enumerate(zip(plans, primaries)):
            _deadline(deadline)
            tiles.append(_finish_tile(display_list, plan, item, frames, renderer, request["sources"], output,
                                      index, directory, fitz, Image, ImageDraw, ImageFilter, deadline))
            item["image"].close(); item["image"] = None
        _deadline(deadline)
        return {"ok": True, "schemaVersion": "drawing-document-comparison-display-batch.v1", "displayOnly": True,
                "quantityEligible": False, "parentStatisticsUnchanged": True, "tiles": tiles,
                "render": {"sizeBytes": len(output), "sha256": hashlib.sha256(output).hexdigest(), "parts": directory}}, output
    finally:
        display_list = None
        for item in primaries:
            if item["image"] is not None:
                item["image"].close()
        pages.clear()
        # Attempt every close even if an individual native close raises.
        close_failure = None
        for document in documents:
            try:
                document.close()
            except Exception as error:
                if close_failure is None:
                    close_failure = error
        if close_failure is not None and sys.exc_info()[0] is None:
            raise close_failure


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            core.reject("invalid_request", "Duplicate comparison batch fields are not permitted.")
        result[key] = value
    return result


def main():
    try:
        header = sys.stdin.buffer.readline(MAX_HEADER_BYTES + 1)
        if len(header) > MAX_HEADER_BYTES or not header.endswith(b"\n"):
            core.reject("invalid_request", "Invalid bounded comparison batch request.")
        request = _parse_request(json.loads(header, object_pairs_hook=_unique_object))
        core.base.apply_resource_limits(request)
        content = sys.stdin.buffer.read(core.MAX_INPUT + 1)
        metadata, images = compare_batch(content, request)
        metadata["resourceUsage"] = core.base.resource_usage()
        encoded = json.dumps(metadata, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
        if len(encoded) > MAX_HEADER_BYTES or len(images) > MAX_IMAGE_BYTES:
            core.reject("requires_capacity", "The complete display batch exceeds its fixed output budget.")
        # Emit nothing until every tile succeeds. The API must additionally
        # await actual child close and its final authority fence before HTTP.
        sys.stdout.buffer.write(encoded + b"\n")
        sys.stdout.buffer.write(images)
    except MemoryError:
        core.base.fail("requires_capacity", "The bounded comparison batch exceeded its configured memory budget.")
    except ValueError as error:
        if error.args and isinstance(error.args[0], tuple):
            core.base.fail(*error.args[0])
        core.base.fail("invalid_pdf", "The comparison batch request or PDF is invalid.")
    except Exception:
        core.base.fail("invalid_pdf", "The comparison batch could not be rendered safely.")


if __name__ == "__main__":
    main()
