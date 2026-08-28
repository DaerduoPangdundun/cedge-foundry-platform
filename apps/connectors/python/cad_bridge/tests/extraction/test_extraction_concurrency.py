from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import ezdxf

import bridge
from cad.extraction.cad_cached_views import resolve_verified_extraction

WORKER = """
import json, sys
sys.path.insert(0, {module_root!r})
import bridge
request = json.loads({request!r})
result = bridge.CAD_OPERATIONS.extract(request)
assert result["ok"], result.get("diagnostics")
print(json.dumps(result["manifestSha256"]))
"""


class RacingWritersConvergeTest(unittest.TestCase):
    """Two connector processes may extract the same drawing concurrently.

    Deterministic gzip (mtime=0) plus atomic per-file replaces must let the
    interleaved writes converge: whichever manifest lands last matches every
    table file on disk, so later verified-cache probes succeed instead of
    failing closed forever.
    """

    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="foundry-cad-race-")
        self.root = Path(self.temporary.name)
        self.source_root = self.root / "source"
        self.source_root.mkdir()
        drawing = ezdxf.new("R2018")
        modelspace = drawing.modelspace()
        modelspace.add_line((0, 0), (30, 40))
        modelspace.add_text("DN65", dxfattribs={"height": 250}).set_placement((0, 0))
        block = drawing.blocks.new("消火栓")
        block.add_circle((0, 0), 10)
        modelspace.add_blockref("消火栓", (100, 200))
        self.dxf_path = self.source_root / "race.dxf"
        drawing.saveas(self.dxf_path)
        self.request = {
            "sourceRoot": str(self.source_root),
            "artifactRoot": str(self.root / "artifacts"),
            "file": self.dxf_path.name,
        }

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def _spawn_worker(self) -> subprocess.Popen:
        script = WORKER.format(
            module_root=str(Path(bridge.__file__).parent),
            request=json.dumps(self.request),
        )
        return subprocess.Popen(
            [sys.executable, "-c", script],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
        )

    def test_parallel_extracts_leave_a_verifiable_state(self) -> None:
        workers = [self._spawn_worker() for _ in range(3)]
        digests = []
        for worker in workers:
            stdout, stderr = worker.communicate(timeout=120)
            self.assertEqual(worker.returncode, 0, stderr)
            digests.append(json.loads(stdout.strip()))
        # Every writer computed identical bytes for every table.
        self.assertEqual(len(set(digests)), 1)
        # The converged directory verifies for the full table set...
        response = resolve_verified_extraction(
            self.request, list(bridge.TABLE_NAMES), bridge_version=bridge.BRIDGE_VERSION
        )
        self.assertIsNotNone(response)
        self.assertTrue(response["reused"])
        self.assertEqual(digests[0], response["manifestSha256"])
        # ...and for arbitrary subsets of it.
        subset = resolve_verified_extraction(
            self.request, ["texts", "blocks"], bridge_version=bridge.BRIDGE_VERSION
        )
        self.assertIsNotNone(subset)
        self.assertTrue(subset["reused"])


if __name__ == "__main__":
    unittest.main()
