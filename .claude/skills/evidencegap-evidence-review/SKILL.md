---
name: evidencegap-evidence-review
description: Implement or review EvidenceGap claim extraction, provenance, source relationships, coverage or conclusion assessment.
---

# evidencegap-evidence-review


1. Read docs/DOMAIN.md, docs/AI_PIPELINE.md and docs/DATA_MODEL.md from repository root.
2. Separate evidence, extracted claims, model suggestions and human decisions in the implementation.
3. Verify entity/event/time compatibility before proposing contradiction. Keep source independence unknown
   unless explicit provenance and reviewer decision justify a shared-origin relationship.
4. Validate citations against immutable scoped text; test non-BMP Unicode offsets and OCR corrections.
5. Apply deterministic coverage and universal-claim gates. Missing evidence never establishes misconduct.
6. Test supported, contradicted, mixed, insufficient and out_of_scope cases plus stale snapshots.
7. Record model/prompt/snapshot versions and failed cases. Never convert processing failures to verdicts.
