// SSR rendering tests for UI Spec Studio components (ported from notes.test.tsx and stage-content.test.tsx).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_SPEC_YAML } from "../shared/default-spec.ts";
import { domainSections } from "../shared/spec-schema.ts";
import { parseSpecYaml } from "../shared/spec-utils.ts";
import { DomainContent } from "../ui/domain-content.tsx";
import { Note } from "../ui/spec-editor-ui.tsx";
import { StageContent } from "../ui/stage-content.tsx";

const spec = parseSpecYaml(DEFAULT_SPEC_YAML).spec!;

describe("notes hierarchy", () => {
	it("renders an escaped, initially collapsed note and preserves line breaks", () => {
		const html = renderToStaticMarkup(
			createElement(Note, { value: "<script>example</script>\nsecond line", label: "全体方針" }),
		);
		assert.ok(html.includes('<details class="spec-note">'));
		assert.ok(html.includes("<summary>全体方針</summary>"));
		assert.ok(!html.includes(" open"));
		assert.ok(html.includes("&lt;script&gt;example&lt;/script&gt;\nsecond line"));
	});

	for (const value of [undefined, "", " \n "]) {
		it(`omits empty notes: ${JSON.stringify(value)}`, () => {
			assert.equal(renderToStaticMarkup(createElement(Note, { value })), "");
		});
	}

	for (const section of domainSections) {
		it(`keeps domain notes outside ${section} details`, () => {
			const clone = structuredClone(parseSpecYaml(DEFAULT_SPEC_YAML).spec!);
			clone.domain.notes = "DOMAIN_NOTE_EXAMPLE";
			for (const item of clone.domain[section]) item.notes = "ITEM_NOTE_EXAMPLE";
			const render = () =>
				renderToStaticMarkup(
					createElement(DomainContent, {
						spec: clone,
						update: () => {},
						selectedId: "",
						select: () => {},
						domainSection: section,
						selectDomainSection: () => {},
					}),
				);
			const html = render();
			assert.equal(html.split("DOMAIN_NOTE_EXAMPLE").length, 2);
			assert.ok(html.indexOf("DOMAIN_NOTE_EXAMPLE") < html.indexOf("<nav"));
			assert.ok(html.includes("データ・用語全体の検討メモ"));
			if (clone.domain[section].length) {
				assert.ok(html.includes("ITEM_NOTE_EXAMPLE"));
			}
			clone.domain[section] = [];
			assert.equal(render().split("DOMAIN_NOTE_EXAMPLE").length, 2);
		});
	}
});

describe("specification stage composition", () => {
	it("offers a BPMN diagram and addressable specification nodes for business flows", () => {
		const html = renderToStaticMarkup(
			createElement(StageContent, {
				stage: "flows",
				spec,
				update: () => {},
				selectedId: spec.flows[0]!.id,
				select: () => {},
				domainSection: "entities",
				selectDomainSection: () => {},
				valid: true,
			}),
		);
		assert.ok(html.includes('aria-label="作業の受付と登録のBPMN図"'));
		assert.ok(html.includes('id="flow-node-task-intake-request"'));
		assert.ok(html.includes('class="spec-bpmn-canvas"'));
		assert.ok(!html.includes("Mermaidを試作"));
	});

	it("sizes use-case diagrams to their content without changing business-flow sizing", () => {
		const renderStage = (stage: "useCases" | "flows") =>
			renderToStaticMarkup(
				createElement(StageContent, {
					stage,
					spec,
					update: () => {},
					selectedId: "",
					select: () => {},
					domainSection: "entities",
					selectDomainSection: () => {},
					valid: true,
				}),
			);
		assert.ok(renderStage("useCases").includes("spec-diagram-fit-content"));
		assert.ok(!renderStage("flows").includes("spec-diagram-fit-content"));
	});

	it("shows the inferred end actor and an explicit override control", () => {
		const graph = structuredClone(spec);
		const flow = graph.flows[0]!;
		flow.steps.push({ id: "finish", kind: "end" });
		flow.edges = [{ from: flow.steps[flow.steps.length - 2]!.id, to: "finish" }];
		const html = renderToStaticMarkup(
			createElement(StageContent, {
				stage: "flows",
				spec: graph,
				update: () => {},
				selectedId: flow.id,
				select: () => {},
				domainSection: "entities",
				selectDomainSection: () => {},
				valid: true,
			}),
		);
		assert.ok(html.includes("終了担当"));
		assert.ok(html.includes("自動（最後の担当レーン）"));
		assert.ok(html.includes("自動: アクター: 依頼者"));
	});

	for (const [stage, expected] of [
		["domain", "タスク"],
		["flows", "作業の受付と登録"],
		["useCases", "条件による分岐・例外"],
		["screens", "画面の部品"],
		["actions", "操作とその結果"],
	] as const) {
		it(`renders the ${stage} stage`, () => {
			const html = renderToStaticMarkup(
				createElement(StageContent, {
					stage,
					spec,
					update: () => {},
					selectedId: "",
					select: () => {},
					domainSection: "entities",
					selectDomainSection: () => {},
					valid: false,
				}),
			);
			assert.ok(html.includes(expected));
		});
	}
});
