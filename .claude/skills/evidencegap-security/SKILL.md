---
name: evidencegap-security
description: Review EvidenceGap authentication, tenant isolation, uploads, AI prompt injection, audit or deletion changes.
---

# evidencegap-security


1. Read docs/SECURITY.md, docs/API_CONTRACT.md and docs/DEPLOYMENT.md from repository root.
2. Enumerate affected browser/API/worker/blob/cache/model boundaries and authorised roles.
3. Test foreign organisation/project IDs, contributor restrictions, revoked membership and queued jobs.
4. Verify uploaded instructions cannot invoke tools or influence permissions. Check escaping and MIME limits.
5. Trace deletion through source text, blobs, indexes, caches, snapshots, exports and backup replay policy.
6. Inspect logs/client build for secrets and protected content. Record residual risks without claiming
   tamper-proof storage, guaranteed truth or production certification.
