# Geospatial/LGND validation handoff

## Mock-based correctness

Run the focused unit suite with `bun test tests-unit/location-embeddings.test.ts tests-unit/geospatial-mapbox.test.ts`. The suite stubs global `fetch`; these tests verify request shapes, error classification, redaction, zero-coordinate handling, optional reverse-lookup fallback, and the public-token-only static-map rule without contacting a provider.

The complete repository unit collection is `tests-unit/`. In the current sandbox, it reported unrelated setup/module failures: `ENCRYPTION_KEY` was unset for the encryption suite, and AI SDK exports (`streamText`/`useStreamableValue`) were unavailable to existing test mocks. The focused suites passed. Application-only type checking passed with test sources excluded; the repository-wide `tsc` command includes Bun-only test sources and reports missing `bun:test` types.

## Provider coverage verification

Live LGND provider coverage was not run in this environment. Outstanding smoke check: use a configured `LGND_COLLECTION_ID` and `LGND_TENANT_ID` against the LGND embeddings API, record the collection identifier and environment name only, and do not record API keys or Authorization values. No database migration or deployment is needed.

## Follow-up independent bug-fix review prompt

> Review the geospatial/LGND changes on this branch as an independent QCX maintainer. Do not modify files initially. Run the focused mock tests and inspect the LGND request/response path, bounds classification, auth redaction, stream finalization on every outcome, coordinate range validation, Mapbox token safety, map result replay identity, and compatibility with legacy stored chat records. Report each reproducible defect with file/line, minimal reproduction, severity, and a regression test proposal. Do not perform live provider calls or alter credentials. After findings are approved, fix only confirmed defects in separate commits and rerun the focused tests.
