"""Fixed display-only original-page tiles; no OCR/proof metadata can be emitted."""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path
import struct
import sys

_spec = importlib.util.spec_from_file_location("drawing_page_display_core", Path(__file__).with_name("drawing_document_region_worker.py"))
core = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(core)


def main():
    try:
        header = sys.stdin.buffer.readline(core.MAX_HEADER_BYTES + 1)
        if len(header) > core.MAX_HEADER_BYTES or not header.endswith(b"\n"):
            core.reject("invalid_request", "The original-page display request exceeds its fixed header budget.")
        request = json.loads(header, object_pairs_hook=core.unique_object)
        if not isinstance(request, dict) or set(request) != core.REQUEST_KEYS or request.get("operation") != "page_region_display":
            core.reject("invalid_request", "This fixed entry accepts only original-page display tiles.")
        local = dict(request)
        local["operation"] = "region"
        # Only this fixed entry selects display limits. Default region main stays 4/960/600.
        core.validate_request(local, density_limit=64, max_edge=1280, max_dpi=4608, memory_limit=512)
        core.apply_resource_limits(local)
        content = sys.stdin.buffer.read(core.MAX_INPUT_BYTES + 1)
        import pymupdf as fitz
        fitz.TOOLS.mupdf_display_errors(False)
        fitz.TOOLS.mupdf_display_warnings(False)
        result, png = core.render_region(content, local, fitz, density_limit=64, max_edge=1280, max_dpi=4608, memory_limit=512)
        encoded = struct.pack(">f", request["pixelsPerPagePoint"])
        requested = struct.unpack(">f", encoded)[0]
        if requested > request["pixelsPerPagePoint"]:
            requested = struct.unpack(">f", struct.pack(">I", struct.unpack(">I", encoded)[0] - 1))[0]
        if result["render"]["scale"] != requested:
            core.reject("fixed_sampling_limit", "The display tile cannot preserve the requested sampling within its pixel budget.")
        result.update({"kind": "drawing_document_page_display", "schemaVersion": 1, "displayOnly": True,
                       "quantityEligible": False, "requestedPixelsPerPagePoint": request["pixelsPerPagePoint"]})
        metadata = json.dumps(result, separators=(",", ":"), allow_nan=False).encode("utf-8")
        if len(metadata) > core.MAX_HEADER_BYTES:
            core.reject("output_limit", "The original-page display metadata exceeds its bounded header.")
        sys.stdout.buffer.write(metadata + b"\n" + png)
        sys.stdout.buffer.flush()
    except core.RegionError as error:
        core.emit_error(error.code, str(error))
        return 1
    except MemoryError:
        core.emit_error("requires_capacity", "The original-page display exceeded its configured memory budget.")
        return 1
    except Exception:
        core.emit_error("invalid_pdf", "The bounded original-page display could not be rendered.")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
