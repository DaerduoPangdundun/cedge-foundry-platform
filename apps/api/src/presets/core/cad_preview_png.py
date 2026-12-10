"""Rasterize an internally generated CAD preview with bounded dimensions."""
from array import array
import json
import math
import os
from pathlib import Path
import sys

import fitz

MAX_SVG_BYTES = 16 * 1024 * 1024
MAX_PNG_BYTES = 320 * 1024
MESH_WIDTH = 1120
MESH_HEIGHT = 840

def render_svg(source):
    with fitz.open(stream=source, filetype="svg") as document:
        page = document[0]
        if not 0 < page.rect.width <= 1120 or not 0 < page.rect.height <= 840:
            raise ValueError("CAD preview dimensions exceed their budget")
        display_list = page.get_displaylist()
        for scale in (1, 0.8, 0.64, 0.5, 0.4):
            image = display_list.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False).tobytes("png")
            if len(image) <= MAX_PNG_BYTES:
                return image
    raise ValueError("CAD preview exceeds its PNG budget")


def mesh_png(pixels):
    pixmap = fitz.Pixmap(fitz.csRGB, MESH_WIDTH, MESH_HEIGHT, bytes(pixels), False)
    return pixmap.tobytes("png")


def triangle_normal(row):
    ax, ay, az = (row[i + 3] - row[i] for i in range(3))
    bx, by, bz = (row[i + 6] - row[i] for i in range(3))
    nx, ny, nz = ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx
    length = math.sqrt(nx * nx + ny * ny + nz * nz)
    if not length or not math.isfinite(length):
        return (0., 0., 1.)
    orientation = -1 if nz < 0 else 1
    factor = orientation / length
    return nx * factor, ny * factor, nz * factor


def mesh_outlines(pixels, depth, faces, normals, scale):
    """Trace visible silhouettes, geometric creases, and depth discontinuities."""
    line_color = bytes((83, 81, 76))
    for y in range(1, MESH_HEIGHT - 1):
        for x in range(1, MESH_WIDTH - 1):
            p = y * MESH_WIDTH + x
            face = faces[p]
            if not face:
                continue
            edge = not (faces[p - 1] and faces[p + 1] and faces[p - MESH_WIDTH] and faces[p + MESH_WIDTH])
            if not edge:
                nx, ny, nz = normals[face - 1]
                for neighbor, delta in ((p - 1, nx), (p - MESH_WIDTH, -ny)):
                    other = faces[neighbor]
                    if other == face:
                        continue
                    ox, oy, oz = normals[other - 1]
                    crease = nx * ox + ny * oy + nz * oz < .819152
                    depth_jump = nz > .035 and abs((depth[neighbor] - depth[p]) * scale - delta / nz) > 3
                    if crease or depth_jump:
                        edge = True
                        break
            if edge:
                pixels[3 * p:3 * p + 3] = line_color


def render_native_mesh(triangles, library):
    from ctypes import CDLL, POINTER, c_double, c_int, c_size_t, c_uint8
    from itertools import chain

    if any(len(row) != 10 for row in triangles):
        raise ValueError("Invalid CAD mesh triangle")
    rows = array("d", chain.from_iterable(triangles))
    points = (c_double * len(rows)).from_buffer(rows)
    pixels = (c_uint8 * (3 * MESH_WIDTH * MESH_HEIGHT))()
    native = CDLL(str(library))
    render = getattr(native, "cad_preview_mesh_v2", None)
    if render is None:
        if any(row[9] < 0 for row in triangles):
            return None
        render = native.cad_preview_mesh_v1
    render.argtypes = [POINTER(c_double), c_size_t, POINTER(c_uint8), c_size_t]
    render.restype = c_int
    status = render(points, len(triangles), pixels, len(pixels))
    if status:
        raise ValueError({
            1: "Invalid CAD mesh geometry",
            2: "CAD mesh exceeds its scanline budget",
            3: "CAD mesh exceeds its depth sampling budget",
        }.get(status, "CAD mesh rasterizer failed"))
    return mesh_png(pixels)


def render_mesh(source):
    triangles = json.loads(source)
    if not 0 < len(triangles) <= 116_666:
        raise ValueError("CAD mesh exceeds its triangle budget")
    extension = ".dll" if sys.platform == "win32" else ".dylib" if sys.platform == "darwin" else ".so"
    configured_library = os.environ.get("FOUNDRY_CAD_PREVIEW_MESH_LIBRARY")
    library = Path(configured_library).resolve() if configured_library else Path(__file__).resolve().with_name("cad_preview_mesh" + extension)
    if configured_library or library.is_file():
        rendered = render_native_mesh(triangles, library)
        if rendered is not None:
            return rendered
    min_x = min(min(row[0], row[3], row[6]) for row in triangles)
    max_x = max(max(row[0], row[3], row[6]) for row in triangles)
    min_y = min(min(row[1], row[4], row[7]) for row in triangles)
    max_y = max(max(row[1], row[4], row[7]) for row in triangles)
    width, height, margin = MESH_WIDTH, MESH_HEIGHT, 32
    span_x, span_y = max_x - min_x, max_y - min_y
    scale = min((width - 2 * margin) / max(span_x, 1e-12), (height - 2 * margin) / max(span_y, 1e-12))
    if not math.isfinite(scale) or scale <= 0:
        raise ValueError("CAD preview extent is invalid")
    left, top = (width - span_x * scale) / 2, (height - span_y * scale) / 2
    depth = array("d", [-math.inf]) * (width * height)
    faces = array("I", [0]) * (width * height)
    normals = [triangle_normal(row) for row in triangles]
    pixels = bytearray(bytes((238, 242, 244)) * (width * height))
    scanlines = 0
    pixel_visits = 0
    for face, row in enumerate(triangles, 1):
        vertices = [(left + (row[i] - min_x) * scale, top + (max_y - row[i + 1]) * scale, row[i + 2]) for i in (0, 3, 6)]
        edges = []
        for edge_index in range(3):
            a, b = sorted((vertices[edge_index], vertices[(edge_index + 1) % 3]), key=lambda point: point[1])
            if a[1] != b[1]:
                edges.append((a, b[1], (b[0] - a[0]) / (b[1] - a[1]), (b[2] - a[2]) / (b[1] - a[1])))
        first_y = max(0, math.ceil(min(point[1] for point in vertices) - 0.5))
        last_y = min(height, math.ceil(max(point[1] for point in vertices) - 0.5))
        scanlines += last_y - first_y
        if scanlines > 4_000_000:
            raise ValueError("CAD mesh exceeds its scanline budget")
        paint = row[9]
        if not math.isfinite(paint) or not -16777216 <= paint <= 69 or int(paint) != paint:
            raise ValueError("Invalid CAD mesh shade or color")
        if paint < 0:
            packed = -1 - int(paint)
            color = packed.to_bytes(3, "big")
        else:
            shade = int(paint) * 4 // 5
            color = bytes((176 + shade, 174 + shade, 168 + shade))
        for y in range(first_y, last_y):
            sample_y = y + 0.5
            hits = [(a[0] + dx * (sample_y - a[1]), a[2] + dz * (sample_y - a[1]))
                    for a, end_y, dx, dz in edges if a[1] <= sample_y < end_y]
            if len(hits) != 2:
                continue
            (x0, z0), (x1, z1) = sorted(hits)
            if x0 == x1:
                continue
            first_x = max(0, math.ceil(x0 - 0.5))
            last_x = min(width, math.ceil(x1 - 0.5))
            pixel_visits += last_x - first_x
            if pixel_visits > 24_000_000:
                raise ValueError("CAD mesh exceeds its depth sampling budget")
            dz = (z1 - z0) / (x1 - x0)
            z = z0 + dz * (first_x + 0.5 - x0)
            for pixel in range(y * width + first_x, y * width + last_x):
                if z > depth[pixel]:
                    depth[pixel] = z
                    faces[pixel] = face
                    pixels[3 * pixel:3 * pixel + 3] = color
                z += dz
    mesh_outlines(pixels, depth, faces, normals, scale)
    return mesh_png(pixels)


source = sys.stdin.buffer.read(MAX_SVG_BYTES + 1)
if len(source) > MAX_SVG_BYTES:
    raise ValueError("CAD preview exceeds its input budget")
mode = sys.argv[1:]
image = render_mesh(source) if mode in (["mesh"], ["step-mesh"]) else render_svg(source)
if mode in (["step-mesh"], ["compact-svg"]) and len(image) > 170 * 1024:
    full_size = fitz.Pixmap(image)
    for scale in (0.8, 0.64, 0.5, 0.4):
        image = fitz.Pixmap(full_size, full_size.width * scale, full_size.height * scale).tobytes("png")
        if len(image) <= 170 * 1024:
            break
    else:
        raise ValueError("CAD preview exceeds its inline PNG budget")
if len(image) > MAX_PNG_BYTES:
    raise ValueError("CAD preview exceeds its PNG budget")
sys.stdout.buffer.write(image)
