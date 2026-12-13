---
name: evidencegap-evaluate
description: Evaluate EvidenceGap AI changes or release readiness using labelled scenarios and critical failure gates.
---

# evidencegap-evaluate


1. Read docs/EVALUATION.md and docs/ACCEPTANCE.md from repository root.
2. Keep gold labels outside prompts, retrieval and model inputs. Split by scenario family.
3. Run deterministic tests and model evaluation separately. Label mock runs explicitly.
4. Report per-class counts, precision/recall, unsupported-as-supported failures, citation validity, latency
   and cost with model/prompt/dataset version. Never hide rejected or timed-out cases.
5. Block release on critical scope, privacy or citation failures. Preserve manual workflow for disabled AI.
6. Document actual test evidence and unmeasured targets in STATUS.md.
