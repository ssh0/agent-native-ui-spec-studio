# UI Spec Studio

UI Spec Studio is a Pi Roam plugin for authoring, validating, visualizing, versioning, and reviewing structured UI specifications (YAML 2.0/2.1) together with AI agents. Each specification lives as a `studio.ui-spec.spec` Thing inside a Place or Session, with a three-mode interface: structured/YAML editor, source-backed AI proposals, and immutable version-bound element reviews.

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
| Read | Viewer | People & Agents | Read YAML, validate, render wireframes and BPMN/Mermaid flows, inspect versions, diffs, and proposals |
| Propose changes | Participant | People & Agents | Create initial 2.0 bootstrap and source-backed change proposals |
| Review | Participant | People & Agents | Record whole-document and version-bound element reviews |
| Edit and approve proposals | Editor | People only (`for: "people"`) | Save canonical YAML, run structured edits, migrate 2.0 to 2.1, approve or reject AI proposals |

## Agent Tools

All agent tools are gated by the `UI Spec tools` (`studio.ui-spec.tools`) setting in each Place:

- `make`: create a UI Spec Thing in the current session or a workspace
- `load`, `validate`, `render_wireframe`, `render_flow`
- `versions`, `proposal_preview`, `bootstrap`, `proposal_create`, `proposals`, `review`

Agents cannot directly mutate canonical YAML or approve their own proposals; human editors apply or reject proposals inside the **AI 仕様案** tab.
Note: Pi Roam v1 does not expose transcript message bodies to plugins, so proposal `sources` record cited session/file references and quoted excerpts as author-attributed evidence (`evidenceVerified: false`).

## Development

```sh
npm run format
npm run check
npm test
npm run test:page
```
