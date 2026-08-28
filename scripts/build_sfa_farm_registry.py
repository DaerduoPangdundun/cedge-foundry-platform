from __future__ import annotations

import argparse
import csv
import re
from pathlib import Path

from pypdf import PdfReader


LAND_ROW = re.compile(r"^(?P<serial>\d+)\s+(?P<body>.+?)\s*$")
LAND_LICENCE = re.compile(r"\b(?P<licence>[A-Z0-9]{8})\b")
SEA_ROW = re.compile(
    r"^(?P<serial>\d+)\s+(?P<farm_number>[A-Z][A-Z0-9()]+)\s+"
    r"(?P<licence>[A-Z0-9]+)\s+(?P<name>.+?)\s*$"
)


def page_lines(path: Path):
    for page_number, page in enumerate(PdfReader(str(path)).pages, start=1):
        for raw_line in (page.extract_text() or "").splitlines():
            line = " ".join(raw_line.split())
            if line:
                yield page_number, line


def parse_land(path: Path, source_url: str) -> list[dict[str, object]]:
    records: list[dict[str, object]] = []
    for page_number, line in page_lines(path):
        row_match = LAND_ROW.match(line)
        if not row_match:
            continue
        serial = int(row_match.group("serial"))
        if not 1 <= serial <= 129:
            continue
        body = row_match.group("body")
        licence_match = LAND_LICENCE.search(body)
        if not licence_match:
            continue
        licence = licence_match.group("licence")
        activity = body[: licence_match.start()].strip()
        name = body[licence_match.end() :].strip()
        if not name:
            continue
        records.append(
            registry_record(
                serial=serial,
                farm_scope="land_based",
                licensed_activity=activity,
                farm_number="",
                licence=licence,
                name=name,
                source_document=path.name,
                source_url=source_url,
                source_last_updated="2026-07-27",
                source_page=page_number,
            )
        )
    return records


def parse_sea(path: Path, source_url: str) -> list[dict[str, object]]:
    records: list[dict[str, object]] = []
    for page_number, line in page_lines(path):
        match = SEA_ROW.match(line)
        if not match:
            continue
        serial = int(match.group("serial"))
        if not 1 <= serial <= 68:
            continue
        records.append(
            registry_record(
                serial=serial,
                farm_scope="sea_based",
                licensed_activity="Fish Culture Farm",
                farm_number=match.group("farm_number"),
                licence=match.group("licence"),
                name=match.group("name"),
                source_document=path.name,
                source_url=source_url,
                source_last_updated="2026-07-03",
                source_page=page_number,
            )
        )
    return records


def registry_record(
    *,
    serial: int,
    farm_scope: str,
    licensed_activity: str,
    farm_number: str,
    licence: str,
    name: str,
    source_document: str,
    source_url: str,
    source_last_updated: str,
    source_page: int,
) -> dict[str, object]:
    scope_code = "LAND" if farm_scope == "land_based" else "SEA"
    return {
        "registryEntryId": f"SFA-{scope_code}-{licence}",
        "sourceSerialNumber": serial,
        "farmScope": farm_scope,
        "licensedActivityAsPrinted": licensed_activity,
        "officialFarmNumber": farm_number,
        "officialFarmLicenceNumber": licence,
        "officialFarmName": name,
        "sourceDocument": source_document,
        "sourcePage": source_page,
        "sourceUrl": source_url,
        "sourceLastUpdated": source_last_updated,
        "sourceRetrievedAt": "2026-08-02",
        "evidenceStatus": "official_licensed_registry",
        "coordinateStatus": "not_published_in_registry",
        "interpretationBoundary": (
            "SFA licensed-farm identity evidence only; this registry does not publish an address or coordinate."
        ),
    }


def require_complete(records: list[dict[str, object]], scope: str, expected: int) -> None:
    scoped = [record for record in records if record["farmScope"] == scope]
    if len(scoped) != expected:
        raise RuntimeError(f"expected {expected} {scope} rows, parsed {len(scoped)}")
    serials = sorted(int(record["sourceSerialNumber"]) for record in scoped)
    if serials != list(range(1, expected + 1)):
        raise RuntimeError(f"{scope} serial numbers are incomplete")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-dir", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    land_path = args.source_dir / "sfa_licensed_land_based_farms_20260727.pdf"
    sea_path = args.source_dir / "sfa_licensed_sea_based_farms_20260703.pdf"
    records = parse_land(
        land_path,
        "https://www.sfa.gov.sg/docs/default-source/food-farming/licensed-land-based-farms.pdf",
    ) + parse_sea(
        sea_path,
        "https://www.sfa.gov.sg/docs/default-source/food-farming/licensed-sea-based-farms.pdf",
    )

    require_complete(records, "land_based", 129)
    require_complete(records, "sea_based", 68)
    ids = [str(record["registryEntryId"]) for record in records]
    if len(ids) != len(set(ids)):
        raise RuntimeError("registryEntryId is not unique")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as output_file:
        writer = csv.DictWriter(output_file, fieldnames=list(records[0]))
        writer.writeheader()
        writer.writerows(records)

    print(f"wrote {len(records)} governed SFA registry entries to {args.output}")


if __name__ == "__main__":
    main()
