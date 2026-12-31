# UI Spec Studio

UI Spec Studio is a Pi Roam plugin for authoring, validating, visualizing, versioning, auditing, and reviewing structured UI specifications (YAML 2.0/2.1) together with AI agents. Each specification lives as a `studio.ui-spec.spec` Thing inside a Place or Session, with a four-mode interface: structured/YAML editor, multi-perspective AI gap audits & decision log, source-backed AI proposals, and immutable version-bound element reviews.

## Install

Requirements: Node `>=26.15.1` and Pi Roam (`@earendil-works/pi-roam`).

```sh
npm install --ignore-scripts
pi-roam plugin check .
pi-roam plugin install /path/to/ui-spec-studio
```

## Permissions

| Tick | Minimum Role | Audience | Capabilities |
| --- | --- | --- | --- |
| Read | Viewer | People & Agents | Read YAML, validate, analyze coverage, search past discussions, render wireframes and BPMN/Mermaid flows, inspect versions, diffs, findings, decisions, Canvas boards, and proposals |
| Propose changes | Participant | People & Agents | Create initial 2.0 bootstrap/change proposals, propose open decision topics, and export overview/decision comparison `pi.canvas` boards |
| Review | Participant | People & Agents | Record whole-document/element reviews, report findings, and update finding status |
| Request AI gap audits | Participant | People only (`for: "people"`) | Launch multi-perspective AI gap audits and past-chat context-mining runs in the current session via `SessionControl.send` |
| Edit and approve proposals | Editor | People only (`for: "people"`) | Save canonical YAML, run structured edits, migrate 2.0 to 2.1, approve/reject AI proposals, and finalize/supersede decisions |

## Agent Tools

All agent tools are gated by the `UI Spec tools` (`studio.ui-spec.tools`) setting in each Place:

- `make`: create a UI Spec Thing in the current session or a workspace
- `load`, `validate`, `coverage`, `render_wireframe`, `render_flow`
- `versions`, `proposal_preview`, `bootstrap`, `proposal_create`, `proposals`
- `review`, `findings`, `decisions`, `canvas`

Agents cannot directly mutate canonical YAML, trigger audits, approve their own proposals, or finalize decisions; human editors confirm decisions and apply/reject proposals inside **ヌケモレ・決定台帳** and **AI 仕様案**.
Note: Pi Roam v1 does not expose transcript message bodies to plugins, so proposal `sources` record cited session/file references and quoted excerpts as author-attributed evidence (`evidenceVerified: false`).

## Development

```sh
npm run format
npm run check
npm test
CHROMIUM_BIN=/usr/bin/google-chrome npm run test:page
```
