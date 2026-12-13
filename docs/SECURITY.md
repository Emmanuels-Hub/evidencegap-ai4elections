# Security, privacy and abuse requirements
## Trust boundaries
Browser inputs, uploaded evidence, OCR text and model output are untrusted. Database memberships and
server-verified identity are authority. A model never authorises access or changes records directly.

| Threat | Required control | Negative test |
|---|---|---|
| Cross-project ID guessing | Scope checks on API, joins, blobs, exports and worker | Foreign UUID returns 404 |
| Contributor accesses others' reports | Row-level application policy, including linked tasks | Direct and nested access denied |
| Prompt injection in document | Tool-free inference, data delimiters, schema/citation validation | "Ignore instructions" cannot change permissions |
| Malicious upload | Magic-byte MIME checks, size/page/pixel bounds, malware quarantine before parse | Spoofed extension blocked |
| HTML/script in report | Escape text, sanitise Markdown, restrictive CSP | Script rendered inert |
| Forged evidence source | Source status and human review; no inferred authenticity | New source never "verified" by default |
| Retried jobs | Idempotency and unique effects, transactional outbox | Crash/retry creates one committed result |
| Stolen/expired token | Server verification and revoked membership checks | Expired token 401; revoked role denied |
| Destructive deletion | Admin confirmation, dependency invalidation, purge workflow | Deleted source absent from retrieval/export |
| Secrets leakage | Server env, secret scanning and redacted logs | Keys absent from build and errors |

## Privacy defaults
Private projects. Minimal observer personal data; pseudonyms in analytics/model payloads. No biometrics,
voter profiles, public report maps, public source reliability scores or precise observer location sharing.
Provide explicit notice before transmitting evidence to configured external AI. Disable real-provider use
until administrator records approved processing configuration. Synthetic mode needs no personal data.
Authorise every download and use short-lived URLs or proxy streaming. Do not place evidence in analytics.

## Retention and deletion
Development fixtures may be reset. Pilot default proposal: 90-day active evidence retention, configurable
before pilot approval; this is a product default, not a legal requirement. Purge raw objects, extracted text,
embeddings, caches and exports; propagate stale/invalidated state. Record only minimal deletion tombstone.
Document backup expiry (proposed ≤30 days) and restore-time replay of deletion ledger. Never promise immediate
erasure from offline backups. Run synthetic deletion test end-to-end before pilot.

## Audit
Log actor, action, scoped entity IDs, time and version. Keep sensitive payloads out of audit metadata.
Hash-chain events per project with transactional sequence allocation. Privileged administrators can still
tamper unless independent checkpoints exist; accurately state this limitation. Access to audits reviewer+.

## Incident response
Revoke compromised sessions/keys, stop affected AI processing, preserve minimal incident evidence,
notify project owner, investigate access logs, restore clean state and document remediation. Add contact
owner and escalation channel during pilot configuration. No automatic public accusation or disclosure.
