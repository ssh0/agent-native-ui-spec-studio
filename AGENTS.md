# UI Spec Studio — Agent Guide

UI Spec Studio is a Pi Roam v1 plugin (`studio.ui-spec`) for collaborative, chat-first structured UI specification authoring (YAML 2.0/2.1).

## Structure

- `plugin.json` / `plugin.ts`: manifest (`requires: ["pi.harness", "pi.sessions"]`) and namespace maker (`uiSpecPlugin = plugin("studio.ui-spec")`).
- `contract.ts`: `SpecKind` (document, immutable versions, element reviews, proposals, findings, decisions, `requestAudit`), `SpecToolsKind` (per-place tool switches), `SpecView`.
- `spec-logic.ts`: pure state transitions, optimistic concurrency, validation, migration, proposal diff/decision logic, findings/decision-log transitions, and `buildAuditPrompt`.
- `server.ts`: `thingServer` backed by Chord `thingValue` storage (`SpecStore` v1 untouched, `SpecAuditStore` v1, `SpecSwitches` v2 with migration) and `serveToolSwitches`.
- `worker.ts`: switchable agent tools (`studio__ui_spec__spec__*`) including `coverage`, `findings`, `decisions`, and `@`-mention expansion with active decisions summary.
- `web.tsx` & `ui/`: unified `SpecStudioScreen` view (Editor / Gap Audit & Decision Log / AI Proposals / Version Reviews tabs), `ui/spec-audit-tab.tsx`, route shape (`ui/spec-route.ts`), diagram previews (BPMN Kit with bundled CSS + host `peleDiagrams` Mermaid), and self-contained CSP-safe CSS (`ui/spec-studio.css`).
- `shared/`: pure domain modules (Zod schema, relations, coverage/domain-signal analyzer, edit operations, 2.0→2.1 migration, BPMN/Mermaid rendering, generated lists, version diffs).
- `test/`: `node:test` unit tests, SSR tests, `kindServer` server & SQLite migration tests, `testHarness` agent tests, and `componentPage` browser tests.

## Rules

- Keep `edit` (`updateYaml`, `editStructured`, `migrateTo21`, `decideProposal`, `decideTopic`) and `audit` (`requestAudit`) ticks marked `for: "people"` in `contract.ts`. Agents draft proposals, report findings, and propose open decisions; human editors apply/reject proposals and finalize decisions.
- Keep stored schemas in `server.ts` free of bounds/regex patterns (Pi Roam `data.md` fingerprint rule). Put wire bounds in `contract.ts`. Never modify shipped stored versions in place.
- Keep all relative imports using explicit `.ts` / `.tsx` extensions (Node runs TypeScript ESM directly). Never add host packages (`@earendil-works/pi-roam`, `react`, `react-dom`, `@earendil-works/elanor-react`, `@earendil-works/elanor-markdown`) to `dependencies`.
- See `docs/spec-format.md` for the YAML 2.0/2.1 specification contract.

## Verification

```sh
npm run format
npm run check
npm test
CHROMIUM_BIN=/usr/bin/google-chrome npm run test:page
```
