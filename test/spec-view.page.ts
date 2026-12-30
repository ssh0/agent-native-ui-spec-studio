// End-to-end headless browser test for UI Spec Studio (`SpecView`) via Pi Roam `openPage`.
// Uses `stagePlugin()` so Chord resolves `/v1/harness` outside the plugin's own root.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, targetPath, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SpecKind, SpecView } from "../contract.ts";
import { DEFAULT_SPEC_YAML } from "../shared/default-spec.ts";
import { stagePlugin } from "./stage-plugin.ts";

it("renders UI Spec Studio tabs, styled BPMN/Mermaid diagrams, and triggers no CSP violations", async () => {
	const staged = stagePlugin();
	const page = await openPage({ plugins: [staged.dir], as: owner, viewport: DESKTOP }, context);
	try {
		const things = await thingsStore(page.server.host, context);
		const pi = things.pi;
		const spec = await things.make(
			{
				workspace: pi,
				kind: SpecKind.name,
				name: "Demo Spec",
				input: { yaml: DEFAULT_SPEC_YAML },
				by: { kind: "person", person: page.as.person },
			},
			context,
		);
		await page.open(
			targetPath([pi], { kind: "thing", workspace: pi, thing: spec }, { kind: "view", view: SpecView }),
		);
		await page.browser.wait('document.body.innerText.includes("UI仕様スタジオ")');
		await page.browser.wait('document.body.innerText.includes("データ・用語")');
		await page.browser.wait('document.body.innerText.includes("AI 仕様案")');
		await page.browser.wait('document.body.innerText.includes("版別レビュー")');

		await page.browser.evaluate(
			'window.__cspViolations = []; document.addEventListener("securitypolicyviolation", (e) => window.__cspViolations.push({ directive: e.violatedDirective, blocked: e.blockedURI, sample: e.sample }));',
		);

		// Stage 2: Business flow (BPMN 2.0 via @bpmnkit/canvas)
		await page.browser.click("nav.spec-stage-nav button:nth-of-type(2)");
		await page.browser.wait(
			'document.querySelector(".spec-bpmn-canvas .bpmnkit-canvas-host > svg") !== null && (document.querySelector(".spec-bpmn-canvas .bpmnkit-canvas-host > svg > g")?.getAttribute("transform") ?? "").startsWith("translate(")',
		);
		const bpmn = await page.browser.evaluate<{
			width: number;
			height: number;
			shapeFill: string | null;
			shapeStrokeWidth: string | null;
			edgeFill: string | null;
			transform: string;
		}>(`(() => {
			const svg = document.querySelector(".spec-bpmn-canvas .bpmnkit-canvas-host > svg");
			const rect = svg?.getBoundingClientRect();
			const shape = svg?.querySelector(".bpmnkit-shape-body");
			const edge = svg?.querySelector(".bpmnkit-edge-path");
			const viewportG = svg?.querySelector("g");
			return {
				width: rect?.width ?? 0,
				height: rect?.height ?? 0,
				shapeFill: shape ? getComputedStyle(shape).fill : null,
				shapeStrokeWidth: shape ? getComputedStyle(shape).strokeWidth : null,
				edgeFill: edge ? getComputedStyle(edge).fill : null,
				transform: viewportG?.getAttribute("transform") ?? "",
			};
		})()`);
		assert.ok(bpmn.width > 400, `Expected BPMN SVG width > 400, got ${bpmn.width}`);
		assert.ok(bpmn.height >= 300, `Expected BPMN SVG height >= 300, got ${bpmn.height}`);
		assert.notEqual(bpmn.shapeFill, "rgb(0, 0, 0)", "BPMN shape must not fall back to black fill");
		assert.notEqual(bpmn.shapeStrokeWidth, "0px", "BPMN shape must have visible stroke width");
		assert.equal(bpmn.edgeFill, "none", "BPMN edge path must not be filled");
		assert.ok(bpmn.transform.startsWith("translate("), `Expected fitted transform, got ${bpmn.transform}`);

		// Stage 3: Use cases (Mermaid via @earendil-works/elanor-markdown/react) + zoom
		await page.browser.click("nav.spec-stage-nav button:nth-of-type(3)");
		await page.browser.click(".spec-stage-detail details.spec-disclosure > summary");
		await page.browser.wait(
			'document.querySelector(".spec-flow-canvas figure[data-state=\\"drawn\\"] svg") !== null',
		);
		await page.browser.click('.spec-diagram-zoom button[aria-label="拡大"]');
		await page.browser.wait('document.querySelector(".spec-flow-canvas")?.getAttribute("data-zoom") === "125"');

		await page.browser.click("nav.spec-mode-tabs button:nth-child(2)");
		await page.browser.wait('document.body.innerText.includes("仕様案はまだありません。")');

		await page.browser.click("nav.spec-mode-tabs button:nth-child(3)");
		await page.browser.wait('document.body.innerText.includes("表示する版")');

		const violations =
			await page.browser.evaluate<
				Array<{
					directive: string;
					blocked: string;
					sample: string;
				}>
			>("window.__cspViolations");
		assert.deepEqual(violations, []);
	} finally {
		await page.close(context);
	}
});
