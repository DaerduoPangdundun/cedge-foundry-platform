# Hong Kong school demo artifacts

This directory contains the checked-in PDFs, email manifest, and customer-demo videos used by the Hong Kong school demonstration workflows.

Generators and senders resolve artifacts from this directory:

- `tools/demos/hong-kong/generate_hk_school_synthetic_admissions_documents.py`
- `tools/demos/hong-kong/generate_hk_school_complex_scenario_documents.py`
- `tools/demos/hong-kong/generate_hk_school_complex_scenarios.mjs`
- `tools/demos/hong-kong/send_hk_school_complex_scenario_emails.mjs`

The repository-root `output/` directory is intentionally ignored and must only be used for disposable local output.
