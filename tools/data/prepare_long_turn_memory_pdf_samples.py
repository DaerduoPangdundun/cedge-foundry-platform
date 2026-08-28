from __future__ import annotations

import argparse
import json
import re
from pathlib import Path
from urllib.request import Request, urlopen

try:
    from pypdf import PdfReader
except ImportError as error:
    raise SystemExit("Missing dependency: install pypdf before preparing PDF samples.") from error


SAMPLES = [
    {
        "documentId": "attention-is-all-you-need",
        "title": "Attention Is All You Need",
        "url": "https://arxiv.org/pdf/1706.03762.pdf",
    },
    {
        "documentId": "nist-ai-risk-management-framework",
        "title": "NIST AI Risk Management Framework",
        "url": "https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf",
    },
]


def download(url: str, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and target.stat().st_size > 0:
        return
    request = Request(url, headers={"User-Agent": "foundry-platform-long-turn-memory-smoke/1.0"})
    with urlopen(request, timeout=60) as response:
        target.write_bytes(response.read())


def normalize_text(text: str, limit: int) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    return text[:limit]


def extract_pdf_text(path: Path, page_limit: int, char_limit: int) -> str:
    reader = PdfReader(str(path))
    chunks: list[str] = []
    for page in reader.pages[:page_limit]:
        chunks.append(page.extract_text() or "")
    return normalize_text("\n\n".join(chunks), char_limit)


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare public PDF samples for long-turn memory ingest.")
    parser.add_argument("--out", default=".platform/long-turn-memory/pdf-samples")
    parser.add_argument("--page-limit", type=int, default=8)
    parser.add_argument("--char-limit", type=int, default=16000)
    parser.add_argument("--dataset-id", default="public-pdf-long-turn-memory")
    parser.add_argument("--embed", action="store_true")
    args = parser.parse_args()

    out = Path(args.out)
    pdf_dir = out / "pdf"
    documents = []
    for sample in SAMPLES:
        filename = f"{sample['documentId']}.pdf"
        pdf_path = pdf_dir / filename
        download(sample["url"], pdf_path)
        text = extract_pdf_text(pdf_path, args.page_limit, args.char_limit)
        documents.append({
            "documentId": sample["documentId"],
            "title": sample["title"],
            "text": text,
            "sourceUri": sample["url"],
            "tags": ["public-pdf", "long-turn-memory"],
        })

    payload = {
        "datasetId": args.dataset_id,
        "title": "Public PDF long-turn memory smoke",
        "scope": "project",
        "chunkChars": 1400,
        "overlapChars": 180,
        "embed": bool(args.embed),
        "documents": documents,
    }
    out.mkdir(parents=True, exist_ok=True)
    payload_path = out / "ingest-payload.json"
    payload_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(json.dumps({
        "payload": str(payload_path),
        "documents": len(documents),
        "pdfDir": str(pdf_dir),
        "chars": sum(len(document["text"]) for document in documents),
    }, indent=2))


if __name__ == "__main__":
    main()
