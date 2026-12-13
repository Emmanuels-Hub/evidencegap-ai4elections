# Dependency audit triage

Run: `npm audit` on 2026-11-12 against the committed lockfile. Result: **0 critical, 5 high, 24 moderate** (29 advisories).
No advisory was "fixed" by blindly running `npm audit fix --force`; each group is triaged below. Re-run and update this file
before any real deployment and whenever dependencies change. This is a triage, not a clean bill: nothing here says the
project is production ready.

## High (5)

| Package(s) | Direct? | Advisory | Where it runs | Triage |
|---|---|---|---|---|
| `@grpc/grpc-js` via `@firebase/firestore`, `@firebase/firestore-compat`, `firebase` | `firebase` (web SDK) is a dev dependency of the tests only | `getAuthContext` can return unauthorised certificates in some configurations | Only inside the vitest integration/rules tests against the local emulator. The web app does not import the Firestore client SDK (clients never talk to Firestore; ADR-3/ADR-10). | Not exploitable in the shipped surface. Fix needs a `firebase` major bump (npm proposes 9.14.0, an old line, so it is not a real fix). Re-check when `@firebase/rules-unit-testing` publishes a release that depends on a patched `@grpc/grpc-js`. |
| `@firebase/rules-unit-testing` | yes (dev) | transitive, same chain | tests only | Same as above. |

## Moderate (24), grouped

| Group | Packages | Where it runs | Triage |
|---|---|---|---|
| Lint toolchain | `eslint`, `@eslint/js`, `@eslint/config-array`, `typescript-eslint` family, `minimatch`, `glob` (ReDoS-style / path traversal after abort) | developer machines and CI only, run on our own source | Accept. Upgrading `eslint`/`typescript-eslint` within the compatible line is a safe, reversible follow-up; scheduled, not done here to avoid mixing a toolchain upgrade into the M7 change. |
| Firebase CLI | `firebase-tools`, `@google-cloud/pubsub`, `@opentelemetry/core`, `archiver*`, `zip-stream`, `exegesis`, `rimraf`, `gaxios`, `gcp-metadata`, `google-gax`, `uuid` (v3/v5/v6 with a caller-supplied buffer), `re2` | the local emulator and deploy CLI; never part of the deployed functions bundle | Accept for local use. Keep the CLI current; the emulator must stay bound to localhost (it is). |

## Runtime check

The deployed artefacts are `apps/functions` (Cloud Functions) and `apps/web` (static). The audit above lists **no advisory
that is reachable from either bundle**: the affected packages are dev/test/CLI only. This was checked by reading the
dependency paths (`via`) in `npm audit --json`, not by an exhaustive reachability analysis.

## Follow-ups (not done)

1. Upgrade `eslint` / `typescript-eslint` to the patched minors and re-run lint.
2. Upgrade `firebase-tools` and `@firebase/rules-unit-testing` when patched releases exist; re-run integration tests.
3. CI keeps `npm audit --audit-level=high` as a non-blocking report. Make it blocking once the high advisories above
   clear, or add an explicit, dated allow-list with owners.
