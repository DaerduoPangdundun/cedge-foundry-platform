"""Ephemeral display tiles. This entry cannot emit formal comparison/proof metadata."""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path
import sys

_spec = importlib.util.spec_from_file_location("drawing_display_core", Path(__file__).with_name("drawing_document_visual_compare_worker.py"))
core = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(core)


def main():
    try:
        header = sys.stdin.buffer.readline(16385)
        if len(header) > 16384 or not header.endswith(b"\n"):
            core.reject("invalid_request", "Invalid bounded comparison display request.")
        request = json.loads(header)
        required = {"operation", "pairingConfirmed", "sources", "matrix", "bounds", "excludedBounds", "pixelTolerance", "registrationTolerancePixels", "minRegionPixels", "pixelsPerPagePoint", "runtimeMemoryLimitMiB"}
        if not isinstance(request, dict) or set(request) != required or request.get("operation") != "comparison_region_display":
            core.reject("invalid_request", "This fixed entry accepts only source-bound comparison display tiles.")
        core.base.apply_resource_limits(request)
        content = sys.stdin.buffer.read(core.MAX_INPUT + 1)
        # Only this fixed server entry chooses 32. Request fields cannot raise
        # the limit. The ordinary compare_visual main keeps its default 4.
        formal_request = dict(request)
        formal_request["operation"] = "compare_visual"
        rendered, images = core.compare(content, formal_request, density_limit=32, display_only=True)
        fields = ("frames", "renderer", "matrix", "bounds", "requestedBounds", "pixelWidth", "pixelHeight", "pixelsPerPagePoint", "requestedPixelsPerPagePoint", "pixelTolerance", "registrationTolerancePixels", "imageToPage", "render")
        result = {key: rendered[key] for key in fields}
        result.update({"ok": True, "schemaVersion": "drawing-document-comparison-display.v1", "displayOnly": True,
                       "quantityEligible": False, "parentStatisticsUnchanged": True,
                       "sourceSha256s": [source["sourceSha256"] for source in request["sources"]],
                       "resourceUsage": core.base.resource_usage()})
        encoded = json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if len(encoded) > 16384:
            core.reject("output_limit", "Comparison display metadata exceeds its fixed byte budget.")
        sys.stdout.buffer.write(encoded + b"\n" + images)
    except MemoryError:
        core.base.fail("requires_capacity", "The bounded comparison display exceeded its configured memory budget.")
    except ValueError as error:
        if error.args and isinstance(error.args[0], tuple):
            core.base.fail(*error.args[0])
        core.base.fail("invalid_pdf", "The comparison display request or PDF is invalid.")
    except Exception:
        core.base.fail("invalid_pdf", "The comparison display could not be rendered safely.")


if __name__ == "__main__":
    main()
