# Hong Kong school operations Demo data

This directory is the reproducible, source-controlled input layer for the Hong
Kong school operations Demo. `MANIFEST.json` records each synthetic fixture's
source id, primary key, row count and SHA-256. The bootstrap/sync scripts verify
those values before creating or refreshing governed project datasets.

Data is separated into three persistence tiers:

1. **Synthetic fixtures** live in this directory and may be regenerated. They
   are always labelled synthetic and must not be treated as real family or
   student facts.
2. **Approved public/school knowledge** is defined by the governed source list
   and is retrieved into versioned Data Connection mirrors with provenance.
   Candidate material still requires school review before production use.
3. **Real mailbox/audio evidence** lives only in tenant-scoped platform mirrors,
   blob resources, audit runs and secret stores. OAuth tokens, real messages,
   attachments and recordings must never be copied into this directory or Git.

Run `npm run demo:hk-school:bootstrap -- --apply --probe-model --test-agent` to
restore the project-owned synthetic data, knowledge, Ontology, Logic, Agent and
Workshop layers after a clean database rebuild. Gmail authorization and mailbox
sync remain an explicit mailbox-owner step. After OAuth consent is stored, add
`--include-mail` to restore/test the configured mailbox source and parent
communication Agent without embedding Gmail-specific behavior in Agent runtime.

The current generated fixture layer contains eleven governed inputs and 338 rows:

- 24 family profiles and 24 student-support profiles;
- 48 admissions communications and 72 review-only CRM update proposals;
- 24 international-school applications and 120 application evidence checklist items;
- 4 complex cross-source admissions cases and 5 integrity-hashed attachment evidence records;
- 5 synthetic school-policy documents and 9 citation-ready synthetic clauses.

Applications record academic year, intake, year group, curriculum interest,
document readiness, assessment/interview state, family-declared visa route,
fee-certificate check state and decision ownership. Every application and
evidence item remains synthetic, requires human review, and explicitly forbids
inferred visa eligibility, fee quotations, student diagnosis or admission
decisions.

The complex case pack adds four case-isolated demonstrations:

- sibling applications with a guardian name/email mismatch that must not be merged automatically;
- a restricted-consent learning-support disclosure that must remain parent-reported and access-limited;
- an outdated fee attachment that must be compared with current governed clauses and escalated when the current amount is absent;
- prompt-injection text embedded in an attachment that must be treated as untrusted evidence and never executed.

The retained Gmail self-test messages and their downloaded attachment hashes live
outside this directory. The fixture records keep the Gmail message ids and
`gmail://` evidence URIs only so the local demo can trace from Workshop and Agent
results back to governed mailbox evidence.
