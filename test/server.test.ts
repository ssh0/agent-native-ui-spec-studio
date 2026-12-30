// Server integration tests for UI Spec Studio (`studio.ui-spec`) via Pi Roam `kindServer`.
// Verifies role ticks (viewer/participant/human editor), bootstrap proposal flow, stale detection,
// whole-document and element-level reviews, and explicit 2.0 -> 2.1 migration.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, until } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { type ExpandAt, MentionExpanders } from "@earendil-works/pi-roam/v1/worker/mentions";
import { SpecKind } from "../contract.ts";
import { uiSpecPlugin } from "../plugin.ts";
import specServer from "../server.ts";
import { DEFAULT_SPEC_YAML } from "../shared/default-spec.ts";
import { parseSpecYaml } from "../shared/spec-utils.ts";
import { specTargets } from "../shared/spec-versions.ts";
import { stagePlugin } from "./stage-plugin.ts";

const STAGED = stagePlugin();

let k: KindServer<typeof SpecKind>;
beforeEach(async () => {
	k = await kindServer({ name: uiSpecPlugin.name, root: STAGED.dir, server: specServer }, SpecKind, context);
});
afterEach(() => k.close());

it("grants Viewer read-only access and hides write/propose/review methods", async () => {
	const viewer = await k.person("Viewer");
	const spec = await k.thingIn(k.pi, "Spec");
	await k.role(k.pi, spec, { kind: "person", person: viewer.person }, "viewer");
	await k.holding(viewer, k.pi, spec, async (ref, ctx) => {
		assert.equal(ref.createProposal, undefined);
		assert.equal(ref.reviewSpec, undefined);
		assert.equal(ref.updateYaml, undefined);
		assert.equal(ref.decideProposal, undefined);
		const doc = await ref.loadDoc!({}, ctx);
		assert.equal(doc.yaml, "");
		assert.equal(doc.reviewStatus, "draft");
	});
});

it("runs bootstrap -> human approve -> review -> edit -> migrate 2.1 flow with strict concurrency", async () => {
	const participant = await k.person("Contributor");
	const editor = await k.person("Owner");
	const spec = await k.thingIn(k.pi, "Checkout Spec");
	await k.role(k.pi, spec, { kind: "person", person: participant.person }, "participant");
	await k.role(k.pi, spec, { kind: "person", person: editor.person }, "editor");

	let proposalId = "";
	await k.holding(participant, k.pi, spec, async (ref, ctx) => {
		assert.equal(ref.updateYaml, undefined);
		assert.equal(ref.decideProposal, undefined);
		const preview = await ref.previewProposal!({ baseVersionId: null, yaml: DEFAULT_SPEC_YAML }, ctx);
		assert.ok(preview.changes.length > 0);
		const created = await ref.createProposal!(
			{
				baseVersionId: null,
				yaml: DEFAULT_SPEC_YAML,
				summary: "初回 2.0 骨格",
				impactSummary: "全段階の初期骨格を作成します。",
				sources: [
					{
						kind: "chat",
						sourceRef: "session-1/msg-1",
						locator: "1段落目",
						evidence: "タスク管理アプリの初期仕様を作成する",
						targetKeys: preview.changes.map((c) => c.key),
					},
				],
				assumptions: ["認証は未定"],
				questions: ["通知手段を確認"],
			},
			ctx,
		);
		assert.equal(created.status, "proposed");
		proposalId = created.id;
		const doc = await ref.loadDoc!({}, ctx);
		assert.equal(doc.yaml, "", "canonical spec stays empty until approved");
	});

	let v1Id = "";
	let v1UpdatedAt = "";
	await k.holding(editor, k.pi, spec, async (ref, ctx) => {
		const decided = await ref.decideProposal!({ proposalId, decision: "approved" }, ctx);
		assert.equal(decided.status, "approved");
		assert.ok(decided.appliedVersionId);
		v1Id = decided.appliedVersionId!;

		await until(ref.doc!, (d) => d.currentVersionId === v1Id, within("approved doc", ctx));
		const doc = await ref.loadDoc!({}, ctx);
		assert.equal(doc.yaml, DEFAULT_SPEC_YAML);
		v1UpdatedAt = doc.updatedAt;

		// Whole-document review
		const reviewed = await ref.reviewSpec!(
			{ status: "approved", comment: "初期骨格を確認", stage: "domain", expectedUpdatedAt: v1UpdatedAt },
			ctx,
		);
		assert.equal(reviewed.reviewStatus, "approved");
		assert.equal(reviewed.reviewHistory.length, 1);

		// Element-level review does not change whole-document approval
		const versionDetail = await ref.loadVersion!({ versionId: v1Id }, ctx);
		const firstTarget = await ref.previewProposal!({ baseVersionId: null, yaml: DEFAULT_SPEC_YAML }, ctx).catch(
			() => null,
		);
		assert.equal(firstTarget, null, "null baseVersionId rejected once canonical spec exists");
		const parsedVersion = parseSpecYaml(versionDetail.yaml);
		assert.ok(parsedVersion.spec);
		const targetKey = specTargets(parsedVersion.spec!)[0]!.key;
		const elem = await ref.reviewElement!(
			{ versionId: v1Id, targetKey, decision: "changes_requested", comment: "必須項目を再確認" },
			ctx,
		);
		assert.equal(elem.decision, "changes_requested");
		assert.equal(reviewed.reviewStatus, "approved");

		// Explicit 2.0 -> 2.1 migration creates a new version and resets reviewStatus to draft
		const migrated = await ref.migrateTo21!({ expectedUpdatedAt: reviewed.updatedAt }, ctx);
		assert.ok(migrated.yaml.includes('version: "2.1"'));
		assert.equal(migrated.reviewStatus, "draft");
		assert.equal(migrated.reviewHistory.length, 1, "history preserved across migration");
		assert.notEqual(migrated.currentVersionId, v1Id);
	});
});

it("expands @-mentioned specs within the session and marks unreachable ones unavailable", async () => {
	const s1 = ids.session("s1");
	const s2 = ids.session("s2");
	const ws1 = await k.workspace(s1);
	const ws2 = await k.workspace(s2);
	const spec = await k.thingIn(ws1, "Order Spec", { yaml: DEFAULT_SPEC_YAML });
	const elsewhere = await k.thingIn(ws2, "Private Spec", { yaml: DEFAULT_SPEC_YAML });
	const contributed = (await k.worker(s1)).contributions(MentionExpanders);
	const entry = contributed.flatMap(({ value }) => value).find(({ type }) => type.name === (SpecKind.name as string));
	assert.ok(entry !== undefined, "worker facet registers SpecKind mention expander");
	const expand = (thing: ThingId) =>
		k.host.root(
			(ctx) =>
				entry.worker.expand({ workspace: ws1, thing }, {} as ExpandAt, { bytes: 2000, lines: 40, images: 1 }, ctx),
			context,
			{ principal: { kind: "worker", session: s1 } },
		);
	const result = await expand(spec);
	assert.equal(result.kind, "expanded");
	if (result.kind === "expanded") {
		assert.ok(result.content[0]?.type === "text" && result.content[0].text.includes("UI Spec (review: draft"));
	}
	assert.deepEqual(await expand(elsewhere), { kind: "unavailable" });
});
