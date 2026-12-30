# Changelog

## [0.1.0]

- Migrated UI Spec Studio from `@agent-native/*` to a standalone Pi Roam v1 plugin (`studio.ui-spec`).
- Preserved YAML 2.0/2.1 schema validation, structured editor, BPMN 2.0 and Mermaid previews, wireframe rendering, generated lists, immutable version history, element-level reviews, and source-backed AI proposals.
- Replaced Postgres/Drizzle/action routes with Pi Roam Things storage (`SpecKind`) and role-based permissions (`read`, `propose`, `review`, and human-only `edit`).
- Replaced `@agent-native` chat tool bindings with switchable `SpecToolsKind` worker tools and `@`-mention expansion.
