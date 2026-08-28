# CAD bridge tests

Tests mirror the runtime ownership boundaries. Keep a test in the package that
owns the behavior under test; use `integration` only for corpus or real-DWG
flows that cross several packages.

Run the complete suite from the repository root:

```powershell
.\.codex-runtime\cad-takeoff\python\Scripts\python.exe -m unittest discover -s apps\connectors\python\cad_bridge -t apps\connectors\python\cad_bridge -p "test_*.py"
```
