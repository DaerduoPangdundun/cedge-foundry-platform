#!/usr/bin/env python3
"""Generate a deterministic synthetic DXF corpus for CAD connector scale runs.

Usage:
  python generate_synthetic_cad_corpus.py --count 100 --output-dir <dir> [--seed 20260823]

Every drawing is derived from an stable per-file seed so repeated generations
produce byte-identical corpora, which keeps content-addressed artifacts and
scale-matrix resume state valid across machines and reruns.
"""
from __future__ import annotations

import argparse
import hashlib
import os
import re
import subprocess
import sys
from pathlib import Path

import ezdxf
from ezdxf.enums import TextEntityAlignment


DXF2DWG = Path(__file__).resolve().parents[3] / ".codex-runtime" / "cad-takeoff" / "libredwg-0.14.8578-win64" / "dxf2dwg.exe"

ASCII_LAYER_NAMES = {
    "给水-管线": "W-SUPPLY-PIPE",
    "排水-管线": "W-DRAIN-PIPE",
    "消火栓-管线": "W-HYDRANT-PIPE",
    "喷淋-管线": "W-SPRINKLER-PIPE",
    "阀门附件": "W-VALVES",
    "送风-管线": "HVAC-SUPPLY-PIPE",
    "回风-管线": "HVAC-RETURN-PIPE",
    "新风-管线": "HVAC-FRESH-PIPE",
    "风口设备": "HVAC-DIFFUSERS",
    "水管-管线": "HVAC-WATER-PIPE",
    "照明-干线": "E-LIGHT-TRUNK",
    "插座-支线": "E-SOCKET-BRANCH",
    "应急-照明": "E-EMERGENCY",
    "桥架-干线": "E-CABLE-TRUNK",
    "灯具设备": "E-FIXTURES",
    "标注-文字": "ANNO-TEXT",
    "图框": "FRAME",
    "门窗-门": "A-DOORS",
    "门窗-窗": "A-WINDOWS",
    "门窗-洞口": "A-OPENINGS",
}
ASCII_SYMBOL_NAMES = {
    "阀门-蝶阀": "BUTTERFLY-VALVE",
    "水泵-卧式": "PUMP-HORIZONTAL",
    "消火栓-箱": "HYDRANT-CABINET",
    "地漏-圆": "FLOOR-DRAIN",
    "风口-散流器": "DIFFUSER",
    "风机-盘管": "FCU",
    "阀门-电动": "MOTOR-VALVE",
    "温控-面板": "THERMOSTAT",
    "灯具-双管": "LUMINAIRE-2T",
    "插座-五孔": "SOCKET-5H",
    "配电-箱": "DB-BOARD",
    "开关-单联": "SWITCH-1G",
    "门-单扇": "DOOR-SINGLE",
    "门-双扇": "DOOR-DOUBLE",
    "窗-推拉": "WINDOW-SLIDE",
    "窗-固定": "WINDOW-FIXED",
}


def build_drawing(name: str, floor: int, discipline: str, entity_budget: int, ascii_only: bool = False):
    doc = ezdxf.new("R2010", setup=True)
    doc.header["$INSUNITS"] = 4  # millimeters
    doc.header["$EXTMIN"] = (0.0, 0.0, 0.0)
    doc.header["$EXTMAX"] = (42000.0, 29700.0, 0.0)

    def layer_label(label: str) -> str:
        if not ascii_only:
            return label
        return ASCII_LAYER_NAMES.get(label, "GENERIC")

    def symbol_label(label: str) -> str:
        if not ascii_only:
            return label
        return ASCII_SYMBOL_NAMES.get(label, "DEVICE")

    base_layers = ["0", "Defpoints"]
    discipline_layers = {
        "水": ["给水-管线", "排水-管线", "消火栓-管线", "喷淋-管线", "阀门附件"],
        "暖": ["送风-管线", "回风-管线", "新风-管线", "风口设备", "水管-管线"],
        "电": ["照明-干线", "插座-支线", "应急-照明", "桥架-干线", "灯具设备"],
        "建": ["门窗-门", "门窗-窗", "门窗-洞口"],
    }
    for layer in [*base_layers, *discipline_layers.get(discipline, ["通用-管线", "通用-设备"]), "标注-文字", "图框"]:
        resolved = layer_label(layer)
        if resolved not in doc.layers:
            doc.layers.add(resolved)

    block_names = {}
    symbols = {
        "水": [("阀门-蝶阀", 240.0), ("水泵-卧式", 900.0), ("消火栓-箱", 700.0), ("地漏-圆", 120.0)],
        "暖": [("风口-散流器", 300.0), ("风机-盘管", 1100.0), ("阀门-电动", 260.0), ("温控-面板", 180.0)],
        "电": [("灯具-双管", 600.0), ("插座-五孔", 160.0), ("配电-箱", 800.0), ("开关-单联", 140.0)],
        "建": [("门-单扇", 900.0), ("门-双扇", 1500.0), ("窗-推拉", 1800.0), ("窗-固定", 1200.0)],
    }
    for symbol_name, size in symbols.get(discipline, [("设备-通用", 400.0)]):
        block_label = symbol_label(symbol_name)
        block = doc.blocks.new(name=block_label)
        half = size / 2
        block.add_lwpolyline([(0, -half), (half, 0), (0, half), (-half, 0)], close=True)
        block.add_circle((0, 0), half * 0.45)
        block.add_text(block_label, dxfattribs={"height": size * 0.16}).set_placement(
            (half * 0.5, -half * 0.9), align=TextEntityAlignment.LEFT
        )
        block_names[block_label] = size

    model = doc.modelspace()
    rng = deterministic_rng(f"{name}:{discipline}:{floor}")

    grid_rows, grid_columns = 6 + int(rng() * 6), 8 + int(rng() * 10)
    row_spacing, column_spacing = 3200.0, 4200.0
    for row_index in range(grid_rows + 1):
        model.add_line(
            (0, row_index * row_spacing),
            (grid_columns * column_spacing, row_index * row_spacing),
            dxfattribs={"layer": layer_label("图框") if row_index in (0, grid_rows) else "0"},
        )
    for column_index in range(grid_columns + 1):
        model.add_line(
            (column_index * column_spacing, 0),
            (column_index * column_spacing, grid_rows * row_spacing),
            dxfattribs={"layer": layer_label("图框") if column_index in (0, grid_columns) else "0"},
        )

    trunk_layer = layer_label(discipline_layers.get(discipline, ["通用-管线"])[0])
    branch_layer = layer_label(discipline_layers.get(discipline, ["通用-管线"])[1])
    emitted = 0
    while emitted < entity_budget:
        choice = rng()
        if choice < 0.30:
            start_x = rng() * grid_columns * column_spacing
            start_y = rng() * grid_rows * row_spacing
            length = 1800.0 + rng() * 9000.0
            model.add_line(
                (start_x, start_y),
                (min(start_x + length, grid_columns * column_spacing), start_y),
                dxfattribs={"layer": trunk_layer},
            )
            emitted += 1
        elif choice < 0.55:
            points = []
            bulges = []
            steps = 3 + int(rng() * 5)
            cursor_x = rng() * grid_columns * column_spacing * 0.8
            cursor_y = rng() * grid_rows * row_spacing * 0.8
            for _ in range(steps):
                points.append((cursor_x, cursor_y))
                bulges.append(round(rng() * 0.6 - 0.3, 3))
                cursor_x += 600.0 + rng() * 2400.0
                cursor_y += (rng() - 0.5) * 2600.0
            model.add_lwpolyline(points, format="xyb", dxfattribs={"layer": branch_layer})
            emitted += 1
        elif choice < 0.68:
            model.add_circle(
                (rng() * grid_columns * column_spacing, rng() * grid_rows * row_spacing),
                60.0 + rng() * 340.0,
                dxfattribs={"layer": branch_layer},
            )
            emitted += 1
        elif choice < 0.78:
            center_x = rng() * grid_columns * column_spacing
            center_y = rng() * grid_rows * row_spacing
            radius = 90.0 + rng() * 220.0
            model.add_arc(
                (center_x, center_y),
                radius,
                rng() * 180.0,
                180.0 + rng() * 180.0,
                dxfattribs={"layer": branch_layer},
            )
            emitted += 1
        elif choice < 0.92:
            symbol_name = list(block_names)[int(rng() * len(block_names))]
            model.add_blockref(
                symbol_name,
                (rng() * grid_columns * column_spacing, rng() * grid_rows * row_spacing),
                dxfattribs={
                    "layer": branch_layer,
                    "rotation": round(rng() * 360.0, 1),
                    "xscale": 0.8 + rng() * 0.6,
                    "yscale": 0.8 + rng() * 0.6,
                },
            )
            emitted += 1
        elif choice < 0.96 and discipline == "建":
            width_code = ("09", "10", "12")[int(rng() * 3)]
            height_code = ("21", "24")[int(rng() * 2)]
            model.add_text(
                f"{'M' if rng() < 0.6 else 'C'}-{width_code}{height_code}",
                dxfattribs={"layer": layer_label("标注-文字"), "height": 160.0},
            ).set_placement(
                (rng() * grid_columns * column_spacing, rng() * grid_rows * row_spacing),
                align=TextEntityAlignment.MIDDLE_CENTER,
            )
            emitted += 1
        else:
            discipline_tag = {"水": "W", "暖": "H", "电": "E", "建": "A"}.get(discipline, discipline) if ascii_only else discipline
            model.add_text(
                f"{discipline_tag}{floor}-{int(rng() * 900 + 100)} {('DN' if discipline == '水' else 'SC' if discipline == '电' else 'D')}{int(rng() * 250 + 20)}",
                dxfattribs={"layer": layer_label("标注-文字"), "height": 180.0 + rng() * 140.0},
            ).set_placement(
                (rng() * grid_columns * column_spacing, rng() * grid_rows * row_spacing),
                align=TextEntityAlignment.MIDDLE_CENTER,
            )
            emitted += 1

    frame_name = "标题栏-图框" if not ascii_only else "TITLE-FRAME"
    frame = doc.blocks.new(name=frame_name)
    frame.add_lwpolyline([(0, 0), (42000, 0), (42000, 29700), (0, 29700)], close=True)
    title_lines = [f"{name}", f"{discipline.upper()}-{floor:02d}", "SYNTHETIC SCALE CORPUS"]
    for index, line in enumerate(title_lines):
        frame.add_text(line, dxfattribs={"height": 320.0}).set_placement(
            (33000.0, 800.0 + index * 520.0), align=TextEntityAlignment.LEFT
        )
    model.add_blockref(frame_name, (0, 0), dxfattribs={"layer": layer_label("图框")})
    return doc


def deterministic_rng(seed_text: str):
    state = int.from_bytes(hashlib.sha256(seed_text.encode("utf-8")).digest()[:8], "big") | 1

    def next_value():
        nonlocal state
        state = (state * 6364136223846793005 + 1442695040888963407) % (1 << 64)
        return state / float(1 << 64)

    return next_value


_GUID_PATTERN = re.compile(r"^\{[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\}$")
_JULIAN_PATTERN = re.compile(r"^\d{1,10}(\.\d+)?$")
_STAMP_PATTERN = re.compile(r"(@ )\d{4}-\d{2}-\d{2}T[0-9:.+]+$")


def ensure_stable_hash_seed() -> None:
    """Re-exec under a fixed PYTHONHASHSEED.

    ezdxf derives part of the OBJECTS-section ordering from str-keyed
    containers, so CPython's per-process hash randomization otherwise leaks
    into the saved bytes and breaks the byte-identical corpus guarantee.
    """
    if os.environ.get("PYTHONHASHSEED", "") == "0":
        return
    environment = {**os.environ, "PYTHONHASHSEED": "0"}
    raise SystemExit(subprocess.call([sys.executable, *sys.argv], env=environment))


def normalize_volatile_dxf_metadata(path: Path, *, seed_text: str) -> None:
    """Pin ezdxf-written timestamps, GUIDs, and stamps to seed-derived constants.

    ezdxf stamps $TDCREATE/$TDUPDATE, $FINGERPRINTGUID/$VERSIONGUID, and the
    CREATED_BY/WRITTEN_BY metadata with wall-clock values at save time. The
    scale pipeline keys artifacts by drawing content hashes, so those bytes
    must be reproducible across reruns for the corpus to stay resumable.
    """
    digest = hashlib.sha256(f"{seed_text}:meta".encode("utf-8")).hexdigest().upper()

    def derived_guid(tag: str) -> str:
        fragment = hashlib.sha256(f"{seed_text}:{tag}".encode("utf-8")).hexdigest().upper()
        return "{" + f"{fragment[0:8]}-{fragment[8:12]}-{fragment[12:16]}-{fragment[16:20]}-{fragment[20:32]}" + "}"

    lines = path.read_text(encoding="utf-8").splitlines()
    if len(lines) % 2 != 0:
        raise RuntimeError(f"Generated DXF has an odd line count: {path}")
    normalized = list(lines)
    last_header_variable = ""
    guid_slot = 0
    # ASCII DXF strictly alternates group-code and value lines.
    for index in range(0, len(lines), 2):
        code = lines[index].strip()
        value = lines[index + 1].strip()
        try:
            group_code = int(code)
        except ValueError as exc:
            raise RuntimeError(
                f"Generated DXF has an invalid group code at line {index + 1}: {path}"
            ) from exc
        if group_code == 9:
            last_header_variable = value
            continue
        replacement: str | None = None
        if last_header_variable in {"$TDCREATE", "$TDUCREATE", "$TDUPDATE", "$TDUUPDATE"} and group_code == 40 and _JULIAN_PATTERN.fullmatch(value):
            replacement = "2461276.5000000000"
        elif group_code in {1, 2} and _GUID_PATTERN.fullmatch(value):
            replacement = derived_guid("fingerprint" if guid_slot == 0 else "version")
            guid_slot += 1
        else:
            stamped = _STAMP_PATTERN.sub(lambda match: match.group(1) + digest[:19], value)
            replacement = stamped if stamped != value else None
        if replacement is not None:
            normalized[index + 1] = replacement
    path.write_bytes(("\n".join(normalized) + "\n").encode("utf-8"))


def main() -> None:
    ensure_stable_hash_seed()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--count", type=int, default=100)
    parser.add_argument("--dwg-count", type=int, default=0,
                        help="convert the first N drawings to DWG via LibreDWG dxf2dwg and drop their DXF")
    parser.add_argument("--ascii", action="store_true",
                        help="emit ASCII-only layer/block/text content (required for clean dxf2dwg round-trips)")
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--seed", default="20260823")
    args = parser.parse_args()

    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    disciplines = ["水", "暖", "电", "建"]
    written = 0
    for index in range(args.count):
        building = index % 3 + 1
        floor = index // 3 % 18 + 1
        discipline = disciplines[index % len(disciplines)]
        entity_budget = 400 + (index * 137) % 2600
        if args.ascii:
            building_token = f"B{building}"
            discipline_token = {"水": "W", "暖": "H", "电": "E", "建": "A"}.get(discipline, discipline)
            name = f"{building_token}-{discipline_token}-F{floor:02d}-SCALE-{1 + index % 3}-100-N{index:03d}"
            relative_dir = output_dir / building_token / discipline_token
        else:
            name = f"{building}#楼-{discipline}-{floor:02d}层-比例{1 + index % 3}-100-N{index:03d}"
            relative_dir = output_dir / f"{building}#楼" / discipline
        relative_dir.mkdir(parents=True, exist_ok=True)
        doc = build_drawing(name, floor, discipline, entity_budget, ascii_only=args.ascii)
        dxf_path = relative_dir / f"{name}.dxf"
        doc.saveas(dxf_path)
        normalize_volatile_dxf_metadata(dxf_path, seed_text=f"{args.seed}:{name}:{discipline}:{floor}")
        if index < args.dwg_count:
            dwg_path = relative_dir / f"{name}.dwg"
            result = subprocess.run(
                [str(DXF2DWG), "-o", str(dwg_path), str(dxf_path)],
                capture_output=True,
                text=True,
            )
            if result.returncode != 0 or not dwg_path.exists() or dwg_path.stat().st_size == 0:
                raise RuntimeError(f"dxf2dwg failed for {dxf_path.name}: {result.stderr[-400:]}")
            dxf_path.unlink()
        written += 1
    print(f"generated {written} synthetic drawings under {output_dir}")


if __name__ == "__main__":
    main()
