# UI Spec Studio — Agent Guide

UI Spec Studio is a Pi Roam v1 plugin (`studio.ui-spec`) for collaborative, chat-first structured UI specification authoring (YAML 2.0/2.1).

## Structure

- `plugin.json` / `plugin.ts`: manifest and namespace maker (`uiSpecPlugin = plugin("studio.ui-spec")`).
- `contract.ts`: `SpecKind` (document, immutable versions, element reviews, proposals), `SpecToolsKind` (per-place tool switches), `SpecView`.
- `spec-logic.ts`: pure state transitions, optimistic concurrency, validation, migration, and proposal diff/decision logic.
- `server.ts`: `thingServer` backed by Chord `thingValue` storage and `serveToolSwitches`.
- `worker.ts`: switchable agent tools (`studio__ui_spec__spec__*`) and `@`-mention expansion.
- `web.tsx` & `ui/`: unified `SpecStudioScreen` view (Editor / AI Proposals / Version Reviews tabs), route shape (`ui/spec-route.ts`), diagram previews (BPMN Kit + Mermaid), and self-contained CSS (`ui/spec-studio.css`).
- `shared/`: pure domain modules (Zod schema, relations, edit operations, 2.0→2.1 migration, BPMN/Mermaid rendering, generated lists, version diffs).
- `test/`: `node:test` unit tests, SSR tests, `kindServer` server tests, `testHarness` agent tests, and `componentPage` browser tests.

## Rules

- Keep `edit` tick (`updateYaml`, `editStructured`, `migrateTo21`, `decideProposal`) marked `for: "people"` in `contract.ts`. Agents draft proposals via `proposal_preview` + `bootstrap` / `proposal_create`; human editors apply or reject proposals in the **AI 仕様案** tab.
- Keep stored schemas in `server.ts` free of bounds/regex patterns (Pi Roam `data.md` fingerprint rule). Put wire bounds in `contract.ts`.
- Keep all relative imports using explicit `.ts` / `.tsx` extensions (Node runs TypeScript ESM directly). Never add host packages (`@earendil-works/pi-roam`, `react`, `react-dom`, `@earendil-works/elanor-react`) to `dependencies`.
- See `docs/spec-format.md` for the YAML 2.0/2.1 specification contract.

## Verification

```sh
npm run format
npm run check
npm test
CHROMIUM_BIN=/usr/bin/google-chrome npm run test:page
```
