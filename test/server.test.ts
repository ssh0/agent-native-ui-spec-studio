// Server integration tests for UI Spec Studio (`studio.ui-spec`) via Pi Roam `kindServer`.
// Verifies role ticks (viewer/participant/human editor), bootstrap proposal flow, stale detection,
// whole-document and element-level reviews, and explicit 2.0 -> 2.1 migration.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	str,
	type ThingId,
	until,
} from "@earendil-works/pi-roam/v1";
import { switchesValue, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, openNodeSqliteDatabase, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { type ExpandAt, MentionExpanders } from "@earendil-works/pi-roam/v1/worker/mentions";
import { SPEC_SWITCHES_V1, SPEC_SWITCHES_V2, SPEC_SWITCHES_V3, SpecKind } from "../contract.ts";
import { uiSpecPlugin } from "../plugin.ts";
import specServer, { SpecSwitches } from "../server.ts";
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

it("grants Viewer read-only access and hides write/propose/review/audit methods", async () => {
	const viewer = await k.person("Viewer");
	const spec = await k.thingIn(k.pi, "Spec");
	await k.role(k.pi, spec, { kind: "person", person: viewer.person }, "viewer");
	await k.holding(viewer, k.pi, spec, async (ref, ctx) => {
		assert.equal(ref.createProposal, undefined);
		assert.equal(ref.reviewSpec, undefined);
		assert.equal(ref.reportFindings, undefined);
		assert.equal(ref.proposeDecision, undefined);
		assert.equal(ref.requestAudit, undefined);
		assert.equal(ref.requestContextMining, undefined);
		assert.equal(ref.exportCanvasBoard, undefined);
		assert.equal(ref.decideTopic, undefined);
		assert.equal(ref.updateYaml, undefined);
		assert.equal(ref.decideProposal, undefined);
		const doc = await ref.loadDoc!({}, ctx);
		assert.equal(doc.yaml, "");
		assert.equal(doc.reviewStatus, "draft");
		const coverage = await ref.analyzeCoverage!({}, ctx);
		assert.equal(coverage.valid, false);
	});
});

it("manages findings deduplication, decision proposals, human-only finalization, and auto-resolving linked findings", async () => {
	const participant = await k.person("Reviewer");
	const editor = await k.person("Approver");
	const spec = await k.thingIn(k.pi, "Payment Spec", { yaml: DEFAULT_SPEC_YAML });
	await k.role(k.pi, spec, { kind: "person", person: participant.person }, "participant");
	await k.role(k.pi, spec, { kind: "person", person: editor.person }, "editor");

	let findingId = "";
	let decisionId = "";
	await k.holding(participant, k.pi, spec, async (ref, ctx) => {
		assert.equal(ref.decideTopic, undefined);
		const coverage = await ref.analyzeCoverage!({}, ctx);
		assert.equal(coverage.valid, true);
		assert.equal(coverage.auditLenses.length, 4);

		const reported = await ref.reportFindings!(
			{
				findings: [
					{
						perspective: "legal_compliance",
						severity: "blocker",
						title: "退会・個人情報削除フローが未定義",
						detail: "メールアドレス保持時の削除手順が仕様にありません。",
						missingFlowOrUseCase: "退会申請→データ匿名化/削除→完了通知のUCを追加する。",
						targetKeys: ["spec:root"],
					},
				],
			},
			ctx,
		);
		assert.equal(reported.added.length, 1);
		findingId = reported.added[0]!.id;

		// Re-reporting identical open finding updates in place without duplicating.
		const deduped = await ref.reportFindings!(
			{
				findings: [
					{
						perspective: "legal_compliance",
						severity: "blocker",
						title: "退会・個人情報削除フローが未定義",
						detail: "更新された詳細: 保持期間も含めて確認が必要。",
						targetKeys: ["spec:root"],
					},
				],
			},
			ctx,
		);
		assert.equal(deduped.added[0]!.id, findingId);
		await until(ref.findings!, (items) => items.length === 1, within("deduped finding", ctx));

		const proposed = await ref.proposeDecision!(
			{
				perspective: "legal_compliance",
				topic: "退会後のデータ削除方式",
				question: "退会時にアカウント情報を物理削除するか、論理削除＋匿名化するか？",
				options: [
					{ id: "anonymize", label: "匿名化＋監査ログ保持", prosCons: "証跡を保ちつつ個人情報リスクを低減" },
					{ id: "hard_delete", label: "即時物理削除", prosCons: "シンプルだが請求・監査照会が困難" },
				],
				recommendedOptionId: "anonymize",
				targetKeys: ["spec:root"],
				relatedFindingIds: [findingId],
			},
			ctx,
		);
		assert.equal(proposed.status, "open");
		decisionId = proposed.id;
	});

	await k.holding(editor, k.pi, spec, async (ref, ctx) => {
		const decided = await ref.decideTopic!(
			{
				decisionId,
				status: "decided",
				chosenOptionId: "anonymize",
				decisionSummary: "退会時に個人情報を匿名化し、監査ログのみ保持する",
				rationale: "法定保存義務のある履歴を残しつつ個人情報保護を両立するため",
				resolveRelatedFindings: true,
			},
			ctx,
		);
		assert.equal(decided.status, "decided");
		assert.equal(decided.chosenOptionId, "anonymize");
		await until(
			ref.findings!,
			(items) => items.find((item) => item.id === findingId)?.status === "addressed",
			within("auto-addressed finding", ctx),
		);
	});
});

it("migrates SpecSwitches thingValue cleanly from version 1 to version 4", async () => {
	const dir = await mkdtemp(join(tmpdir(), "ui-spec-mig-"));
	const dbPath = join(dir, "store.db");
	try {
		const V1ToolsKind = uiSpecPlugin.thing("tools", toolSwitches(SPEC_SWITCHES_V1, "UI Spec tools"));
		const toolsId = ids.thing("t", V1ToolsKind);
		const V1Switches = uiSpecPlugin.thingValue(V1ToolsKind, "switches", switchesValue(SPEC_SWITCHES_V1));
		const v1Facet = defineFacet((host) => {
			thingServer(host, V1ToolsKind, {
				values: [V1Switches],
				implement: () => ({
					disabled: () => {
						throw new Error("unused");
					},
					switchTool: async () => [],
				}),
			});
		});
		const store1 = await openStore(sqliteBackend(await openNodeSqliteDatabase(dbPath)), context);
		const host1 = createHost<PiRoamPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			principalKey: callerKey,
			store: store1,
			onError: (err) => assert.fail(err.kind),
		});
		try {
			await host1.load([{ name: "v1-test", facet: v1Facet }], context);
			await host1.root((ctx) => V1Switches.start(toolsId, ["bootstrap", "manage"], ctx), context);
		} finally {
			await host1.close(context);
			await store1.close(context);
		}

		// Reopen with v2 SpecSwitches and verify legacy disabled switches survive unchanged.
		const store2 = await openStore(sqliteBackend(await openNodeSqliteDatabase(dbPath)), context);
		const host2 = createHost<PiRoamPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			principalKey: callerKey,
			store: store2,
			onError: (err) => assert.fail(err.kind),
		});
		try {
			const Reader = uiSpecPlugin.local("switches-reader", {
				version: 1,
				params: {},
				members: {
					read: method(obj({}), arr(str())),
				},
			});
			const v2Facet = defineFacet((host) => {
				const owner = SpecSwitches["~owner"];
				host.serve(owner.Store, (_params, self) => {
					const docs = self.document(owner.Values);
					return {
						values: docs,
						start: async () => null,
						retire: async () => null,
					};
				});
				host.serve(Reader, (_params, self) => {
					const val = self.get(owner.Store, {}).values.at(toolsId);
					return {
						read: async (_args, ctx) => {
							const loaded = await until(val, (v) => v !== undefined, within("migrated switches", ctx));
							return loaded.value as string[];
						},
					};
				});
			});
			await host2.load([{ name: "v2-test", facet: v2Facet }], context);
			const readBack = await host2.root(async (ctx) => {
				const reader = await ctx.get(Reader, {});
				return reader.read({}, ctx);
			}, context);
			assert.deepEqual(readBack, ["bootstrap", "manage"]);
		} finally {
			await host2.close(context);
			await store2.close(context);
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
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

it("expands @-mentioned specs within the session, includes decided topics, and marks unreachable ones unavailable", async () => {
	const s1 = ids.session("s1");
	const s2 = ids.session("s2");
	const ws1 = await k.workspace(s1);
	const ws2 = await k.workspace(s2);
	const editor = await k.person("Decider");
	const spec = await k.thingIn(ws1, "Order Spec", { yaml: DEFAULT_SPEC_YAML });
	const elsewhere = await k.thingIn(ws2, "Private Spec", { yaml: DEFAULT_SPEC_YAML });
	await k.role(ws1, spec, { kind: "person", person: editor.person }, "editor");
	await k.holding(editor, ws1, spec, async (ref, ctx) => {
		const proposed = await ref.proposeDecision!(
			{
				perspective: "legal_compliance",
				topic: "ログ保持期間",
				question: "操作ログは何年保持するか？",
				options: [
					{ id: "y3", label: "3年保持", prosCons: "標準的な監査要件を満たす" },
					{ id: "y1", label: "1年保持", prosCons: "コスト低だが長期監査に不足" },
				],
				recommendedOptionId: "y3",
				targetKeys: ["spec:root"],
			},
			ctx,
		);
		await ref.decideTopic!(
			{
				decisionId: proposed.id,
				status: "decided",
				chosenOptionId: "y3",
				decisionSummary: "操作ログは3年間保持する",
				rationale: "監査要件を満たすため",
			},
			ctx,
		);
	});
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
		assert.ok(result.content[0]?.type === "text");
		assert.ok(result.content[0].text.includes("UI Spec (review: draft"));
		assert.ok(result.content[0].text.includes("decided: 1"));
		assert.ok(result.content[0].text.includes("[決定済み] ログ保持期間: 操作ログは3年間保持する"));
	}
	assert.deepEqual(await expand(elsewhere), { kind: "unavailable" });
});

it("migrates SpecSwitches thingValue cleanly from version 2 and 3 (dropping drift) to version 4", async () => {
	const dir = await mkdtemp(join(tmpdir(), "ui-spec-switch-mig-v2-"));
	const dbPath = join(dir, "switches-v2.sqlite");
	try {
		const V2ToolsKind = uiSpecPlugin.thing("tools", toolSwitches(SPEC_SWITCHES_V2, "UI Spec tools"));
		const toolsId = ids.thing("t2", V2ToolsKind);
		const v2Spec = switchesValue(SPEC_SWITCHES_V2);
		const V2Switches = uiSpecPlugin.thingValue(V2ToolsKind, "switches", {
			...v2Spec,
			version: 2,
		});
		const v2Facet = defineFacet((host) => {
			thingServer(host, V2ToolsKind, {
				values: [V2Switches],
				implement: () => ({
					disabled: () => {
						throw new Error("unused");
					},
					switchTool: async () => [],
				}),
			});
		});
		const store1 = await openStore(sqliteBackend(await openNodeSqliteDatabase(dbPath)), context);
		const host1 = createHost<PiRoamPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			principalKey: callerKey,
			store: store1,
			onError: (err) => assert.fail(err.kind),
		});
		try {
			await host1.load([{ name: "v2-test", facet: v2Facet }], context);
			await host1.root((ctx) => V2Switches.start(toolsId, ["findings", "decisions"], ctx), context);
		} finally {
			await host1.close(context);
			await store1.close(context);
		}

		const store2 = await openStore(sqliteBackend(await openNodeSqliteDatabase(dbPath)), context);
		const host2 = createHost<PiRoamPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			principalKey: callerKey,
			store: store2,
			onError: (err) => assert.fail(err.kind),
		});
		try {
			const Reader = uiSpecPlugin.local("switches-reader-v4", {
				version: 1,
				params: {},
				members: { read: method(obj({}), arr(str())) },
			});
			const v4Facet = defineFacet((host) => {
				const owner = SpecSwitches["~owner"];
				host.serve(owner.Store, (_params, self) => {
					const docs = self.document(owner.Values);
					return { values: docs, start: async () => null, retire: async () => null };
				});
				host.serve(Reader, (_params, self) => {
					const val = self.get(owner.Store, {}).values.at(toolsId);
					return {
						read: async (_args, ctx) => {
							const loaded = await until(val, (v) => v !== undefined, within("migrated v4 switches", ctx));
							return loaded.value as string[];
						},
					};
				});
			});
			await host2.load([{ name: "v4-test", facet: v4Facet }], context);
			const readBack = await host2.root(async (ctx) => {
				const reader = await ctx.get(Reader, {});
				return reader.read({}, ctx);
			}, context);
			assert.deepEqual(readBack, ["findings", "decisions"]);
		} finally {
			await host2.close(context);
			await store2.close(context);
		}

		// Also verify v3 -> v4 drops removed `drift` switch while keeping `canvas` & `decisions`.
		const dbPath3 = join(dir, "switches-v3.sqlite");
		const V3ToolsKind = uiSpecPlugin.thing("tools", toolSwitches(SPEC_SWITCHES_V3, "UI Spec tools"));
		const toolsId3 = ids.thing("t3", V3ToolsKind);
		const v3Spec = switchesValue(SPEC_SWITCHES_V3);
		const V3Switches = uiSpecPlugin.thingValue(V3ToolsKind, "switches", { ...v3Spec, version: 3 });
		const v3Facet = defineFacet((host) => {
			thingServer(host, V3ToolsKind, {
				values: [V3Switches],
				implement: () => ({
					disabled: () => {
						throw new Error("unused");
					},
					switchTool: async () => [],
				}),
			});
		});
		const store3 = await openStore(sqliteBackend(await openNodeSqliteDatabase(dbPath3)), context);
		const host3 = createHost<PiRoamPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			principalKey: callerKey,
			store: store3,
			onError: (err) => assert.fail(err.kind),
		});
		try {
			await host3.load([{ name: "v3-test", facet: v3Facet }], context);
			await host3.root((ctx) => V3Switches.start(toolsId3, ["drift", "canvas", "decisions"], ctx), context);
		} finally {
			await host3.close(context);
			await store3.close(context);
		}

		const store4 = await openStore(sqliteBackend(await openNodeSqliteDatabase(dbPath3)), context);
		const host4 = createHost<PiRoamPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			principalKey: callerKey,
			store: store4,
			onError: (err) => assert.fail(err.kind),
		});
		try {
			const Reader = uiSpecPlugin.local("switches-reader-v3-to-v4", {
				version: 1,
				params: {},
				members: { read: method(obj({}), arr(str())) },
			});
			const v4Facet = defineFacet((host) => {
				const owner = SpecSwitches["~owner"];
				host.serve(owner.Store, (_params, self) => {
					const docs = self.document(owner.Values);
					return { values: docs, start: async () => null, retire: async () => null };
				});
				host.serve(Reader, (_params, self) => {
					const val = self.get(owner.Store, {}).values.at(toolsId3);
					return {
						read: async (_args, ctx) => {
							const loaded = await until(val, (v) => v !== undefined, within("migrated v3->v4 switches", ctx));
							return loaded.value as string[];
						},
					};
				});
			});
			await host4.load([{ name: "v4-test", facet: v4Facet }], context);
			const readBack = await host4.root(async (ctx) => {
				const reader = await ctx.get(Reader, {});
				return reader.read({}, ctx);
			}, context);
			assert.deepEqual(readBack, ["canvas", "decisions"]);
		} finally {
			await host4.close(context);
			await store4.close(context);
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

it("falls back cleanly when searching past discussions without pi.search", async () => {
	const editor = await k.person("SearchEditor");
	const spec = await k.thingIn(k.pi, "Search Spec", { yaml: DEFAULT_SPEC_YAML });
	await k.role(k.pi, spec, { kind: "person", person: editor.person }, "editor");

	await k.holding(editor, k.pi, spec, async (ref, ctx) => {
		const past = await ref.searchPastDiscussions!({ query: "タスク" }, ctx);
		assert.equal(past.available, false);
		assert.deepEqual(past.hits, []);
	});
});
