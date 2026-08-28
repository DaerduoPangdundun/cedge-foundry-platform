from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path


def require_imports():
    try:
        import cv2  # type: ignore
    except ImportError as exc:
        raise SystemExit(
            "Missing dependency: opencv-python-headless. Install it with:\n"
            "  python -m pip install opencv-python-headless\n"
            "or add a directory containing cv2 to PYTHONPATH."
        ) from exc
    try:
        from PIL import Image, ImageDraw, ImageFont
    except ImportError as exc:
        raise SystemExit(
            "Missing dependency: Pillow. Install it with:\n"
            "  python -m pip install pillow"
        ) from exc
    return cv2, Image, ImageDraw, ImageFont


def fit_size(width: int, src_width: int, src_height: int) -> tuple[int, int]:
    return width, max(1, round(width * src_height / src_width))


def draw_label(image, label: str, image_module, draw_module, font_module):
    label_height = 34
    canvas = image_module.new("RGB", (image.width, image.height + label_height), "#111111")
    canvas.paste(image, (0, 0))
    draw = draw_module.Draw(canvas)
    try:
        font = font_module.truetype("arial.ttf", 20)
    except OSError:
        font = font_module.load_default()
    draw.rectangle((0, image.height, image.width, image.height + label_height), fill="#111111")
    draw.text((14, image.height + 7), label, fill="#ffffff", font=font)
    return canvas


def read_frame_at_second(cv2, capture, second: int):
    capture.set(cv2.CAP_PROP_POS_MSEC, second * 1000)
    ok, frame = capture.read()
    if ok:
        return frame
    return None


def export_frames(args: argparse.Namespace) -> tuple[list[Path], dict[str, float | int]]:
    cv2, Image, ImageDraw, ImageFont = require_imports()

    input_path = Path(args.input).expanduser().resolve()
    output_dir = Path(args.output).expanduser().resolve()
    frames_dir = output_dir / "frames_1s"
    sheets_dir = output_dir / "sheets_10s"
    frames_dir.mkdir(parents=True, exist_ok=True)
    sheets_dir.mkdir(parents=True, exist_ok=True)

    capture = cv2.VideoCapture(str(input_path))
    if not capture.isOpened():
        raise SystemExit(f"Could not open video: {input_path}")

    fps = float(capture.get(cv2.CAP_PROP_FPS) or 0)
    src_width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    src_height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    frame_total = int(capture.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    if fps <= 0 or src_width <= 0 or src_height <= 0:
        raise SystemExit("Could not read video metadata.")

    duration = frame_total / fps if frame_total > 0 else float(capture.get(cv2.CAP_PROP_POS_MSEC) or 0) / 1000
    last_second = max(0, math.floor(duration))
    frame_width, frame_height = fit_size(args.frame_width, src_width, src_height)

    frame_paths: list[Path] = []
    for second in range(0, last_second + 1, args.every):
        frame = read_frame_at_second(cv2, capture, second)
        if frame is None and second == last_second and second > 0:
            frame = read_frame_at_second(cv2, capture, max(0, second - 1))
        if frame is None:
            print(f"warning: skipped {second}s; frame could not be decoded", file=sys.stderr)
            continue
        frame_rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        image = Image.fromarray(frame_rgb).resize((frame_width, frame_height), Image.Resampling.LANCZOS)
        image = draw_label(image, f"{second:04d}s", Image, ImageDraw, ImageFont)
        frame_path = frames_dir / f"frame_{second:04d}s.png"
        image.save(frame_path)
        frame_paths.append(frame_path)

    capture.release()

    make_sheets(frame_paths, sheets_dir, args.group, args.sheet_width)
    return frame_paths, {
        "fps": fps,
        "duration_seconds": duration,
        "width": src_width,
        "height": src_height,
        "frames_exported": len(frame_paths),
        "group_seconds": args.group,
    }


def make_sheets(frame_paths: list[Path], sheets_dir: Path, group: int, sheet_width: int) -> None:
    _, Image, ImageDraw, ImageFont = require_imports()
    try:
        title_font = ImageFont.truetype("arial.ttf", 24)
        label_font = ImageFont.truetype("arial.ttf", 16)
    except OSError:
        title_font = ImageFont.load_default()
        label_font = ImageFont.load_default()

    cols = 5
    gap = 10
    title_height = 42
    label_height = 28

    for group_start in range(0, len(frame_paths), group):
        group_paths = frame_paths[group_start:group_start + group]
        thumbs = []
        seconds = []
        for frame_path in group_paths:
            image = Image.open(frame_path).convert("RGB")
            raw_second = int(frame_path.stem.split("_")[1].removesuffix("s"))
            seconds.append(raw_second)
            crop = image.crop((0, 0, image.width, image.height - 34))
            thumb_height = max(1, round(sheet_width * crop.height / crop.width))
            thumbs.append(crop.resize((sheet_width, thumb_height), Image.Resampling.LANCZOS))

        rows = math.ceil(len(thumbs) / cols)
        thumb_height = thumbs[0].height if thumbs else 1
        sheet_width_px = cols * sheet_width + (cols + 1) * gap
        sheet_height_px = title_height + rows * (thumb_height + label_height) + (rows + 1) * gap
        sheet = Image.new("RGB", (sheet_width_px, sheet_height_px), "#f4f4f4")
        draw = ImageDraw.Draw(sheet)
        title = f"{seconds[0]:04d}s - {seconds[-1]:04d}s" if seconds else "empty"
        draw.text((gap, 8), title, fill="#111111", font=title_font)

        for index, thumb in enumerate(thumbs):
            col = index % cols
            row = index // cols
            x = gap + col * (sheet_width + gap)
            y = title_height + gap + row * (thumb_height + label_height + gap)
            draw.rectangle((x, y, x + sheet_width, y + thumb_height + label_height), fill="#ffffff")
            sheet.paste(thumb, (x, y))
            draw.text((x + 8, y + thumb_height + 6), f"{seconds[index]}s", fill="#111111", font=label_font)

        sheet.save(sheets_dir / f"sheet_{seconds[0]:04d}_{seconds[-1]:04d}.png")


def main() -> None:
    parser = argparse.ArgumentParser(description="Export 1s video frames and 10s contact sheets.")
    parser.add_argument("input", help="Input video path")
    parser.add_argument("--output", required=True, help="Output directory")
    parser.add_argument("--every", type=int, default=1, help="Frame interval in seconds")
    parser.add_argument("--group", type=int, default=10, help="Frames per contact sheet")
    parser.add_argument("--frame-width", type=int, default=960, help="Single-frame PNG width")
    parser.add_argument("--sheet-width", type=int, default=360, help="Contact sheet thumbnail width")
    args = parser.parse_args()
    if args.every <= 0 or args.group <= 0:
        raise SystemExit("--every and --group must be positive integers")

    frame_paths, meta = export_frames(args)
    print(f"Exported {len(frame_paths)} frames")
    for key, value in meta.items():
        print(f"{key}: {value}")


if __name__ == "__main__":
    main()
