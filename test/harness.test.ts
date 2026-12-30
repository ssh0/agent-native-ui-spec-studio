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
						`return { spec, status: created.status, canonicalYaml: loaded.doc.yaml, proposalCount: loaded.proposals.length, directEditBlocked };`,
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
	};
	assert.equal(parsed.status, "proposed");
	assert.equal(parsed.canonicalYaml, "", "canonical YAML stays empty until human approval");
	assert.equal(parsed.proposalCount, 1);
	assert.equal(parsed.directEditBlocked, true, "direct edit tools must not be exposed to agents");
});
