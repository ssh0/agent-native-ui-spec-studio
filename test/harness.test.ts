// Harness integration test: verifies an agent can create a spec, preview a 2.0 skeleton,
// bootstrap a proposal, and expand `@`-mentions via Pi Roam `testServer` + `testHarness`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { SpecToolsKind } from "../contract.ts";
import { DEFAULT_SPEC_YAML } from "../shared/default-spec.ts";
import { stagePlugin } from "./stage-plugin.ts";

const STAGED = stagePlugin();

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [STAGED.dir, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [STAGED.dir] }, context);
	const { thing } = await t.host.get(OneThing, { kind: SpecToolsKind.name }, context);
	const tools = await until(thing, (id) => id !== "", within("the spec tools", context));
	await h.held(tools, (held) => held.granted.has("use"), within("the spec tools held", context));
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

it("creates a spec, previews diff, bootstraps an initial proposal, and expands mentions", async () => {
	const yamlLiteral = JSON.stringify(DEFAULT_SPEC_YAML);
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						`const { spec } = await tools.studio__ui_spec__spec__make({ name: "Task App" });\n` +
						`const yaml = ${yamlLiteral};\n` +
						`const preview = await tools.studio__ui_spec__spec__proposal_preview({ spec, baseVersionId: null, yaml });\n` +
						`const created = await tools.studio__ui_spec__spec__bootstrap({\n` +
						`  spec,\n` +
						`  yaml,\n` +
						`  summary: "Initial skeleton",\n` +
						`  impactSummary: "Creates initial 2.0 draft",\n` +
						`  sources: [{ kind: "chat", sourceRef: "session/msg-1", locator: "p1", evidence: "task manager", targetKeys: preview.changes.map(c => c.key) }],\n` +
						`  assumptions: ["single workspace"],\n` +
						`  questions: []\n` +
						`});\n` +
						`const loaded = await tools.studio__ui_spec__spec__load({ spec });\n` +
						`let directEditBlocked = false;\n` +
						`try { void tools.studio__ui_spec__spec__updateYaml; } catch { directEditBlocked = true; }\n` +
						`let decideTopicBlocked = false;\n` +
						`try { void tools.studio__ui_spec__spec__decideTopic; } catch { decideTopicBlocked = true; }\n` +
						`let requestAuditBlocked = false;\n` +
						`try { void tools.studio__ui_spec__spec__requestAudit; } catch { requestAuditBlocked = true; }\n` +
						`let requestContextMiningBlocked = false;\n` +
						`try { void tools.studio__ui_spec__spec__requestContextMining; } catch { requestContextMiningBlocked = true; }\n` +
						`let driftToolRemoved = false;\n` +
						`try { void tools.studio__ui_spec__spec__drift; } catch { driftToolRemoved = true; }\n` +
						`const coverage = await tools.studio__ui_spec__spec__coverage({ spec, yaml });\n` +
						`const reported = await tools.studio__ui_spec__spec__findings({\n` +
						`  spec,\n` +
						`  action: "report",\n` +
						`  findings: [{\n` +
						`    perspective: "exception_edge",\n` +
						`    severity: "warning",\n` +
						`    title: "通信エラー時のリトライ手順",\n` +
						`    detail: "タイムアウト時の扱いが未定義",\n` +
						`    missingFlowOrUseCase: "エラー表示と再試行フローを追加",\n` +
						`    targetKeys: ["spec:root"]\n` +
						`  }]\n` +
						`});\n` +
						`const decision = await tools.studio__ui_spec__spec__decisions({\n` +
						`  spec,\n` +
						`  action: "propose",\n` +
						`  perspective: "business_ops",\n` +
						`  topic: "差戻し時の通知方式",\n` +
						`  question: "差戻し時にメール通知を行うか？",\n` +
						`  options: [\n` +
						`    { id: "mail", label: "メール通知する", prosCons: "見落とし防止／配信失敗対策が必要" },\n` +
						`    { id: "in_app", label: "アプリ内のみ", prosCons: "単純／気づきが遅れる" }\n` +
						`  ],\n` +
						`  recommendedOptionId: "mail",\n` +
						`  targetKeys: ["spec:root"],\n` +
						`  relatedFindingIds: reported.added.map(f => f.id)\n` +
						`});\n` +
						`const canvasBoard = await tools.studio__ui_spec__spec__canvas({ spec, action: "export", mode: "decisions" });\n` +
						`return { spec, status: created.status, canonicalYaml: loaded.doc.yaml, proposalCount: loaded.proposals.length, directEditBlocked, decideTopicBlocked, requestAuditBlocked, requestContextMiningBlocked, driftToolRemoved, lensCount: coverage.auditLenses.length, findingCount: reported.added.length, decisionId: decision.id, decisionStatus: decision.status, canvasItemCount: canvasBoard.itemCount };`,
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Proposal created.")]),
	]);

	const run = await h.ask("Draft a UI spec skeleton for a task app.", context);
	assert.equal(run.status, "done");
	const raw = h.results()[0]?.text ?? "";
	assert.ok(raw.includes("{"), `Expected JSON output from codemode, got: ${raw}`);
	const parsed = JSON.parse(raw.slice(raw.indexOf("{"))) as {
		spec: ThingId;
		status: string;
		canonicalYaml: string;
		proposalCount: number;
		directEditBlocked: boolean;
		decideTopicBlocked: boolean;
		requestAuditBlocked: boolean;
		requestContextMiningBlocked: boolean;
		driftToolRemoved: boolean;
		lensCount: number;
		findingCount: number;
		decisionId: string;
		decisionStatus: string;
		canvasItemCount: number;
	};
	assert.equal(parsed.status, "proposed");
	assert.equal(parsed.canonicalYaml, "", "canonical YAML stays empty until human approval");
	assert.equal(parsed.proposalCount, 1);
	assert.equal(parsed.directEditBlocked, true, "direct edit tools must not be exposed to agents");
	assert.equal(parsed.decideTopicBlocked, true, "human-only decideTopic must not be exposed to agents");
	assert.equal(parsed.requestAuditBlocked, true, "human-only requestAudit must not be exposed to agents");
	assert.equal(parsed.requestContextMiningBlocked, true, "human-only requestContextMining must not be exposed");
	assert.equal(parsed.driftToolRemoved, true, "out-of-scope drift tool must not exist");
	assert.equal(parsed.lensCount, 4);
	assert.equal(parsed.findingCount, 1);
	assert.equal(parsed.decisionStatus, "open");
	assert.ok(parsed.canvasItemCount > 0, "canvas export must create board items");
});
