// Server facet for UI Spec Studio (`studio.ui-spec`):
// - Stores each spec's document, immutable versions, element reviews, and proposals in `SpecStore` (v1, untouched).
// - Stores multi-perspective audit findings and structured decision logs in `SpecAuditStore` (v1).
// - Migrates `SpecToolsKind` switches cleanly from v1 to v2 (`data.md` compliant).
// - Never checks callers directly except `requestAudit` forwarding to `SessionControl` as the verified signed-in person.

import {
	arr,
	bool,
	type Caller,
	defineFacet,
	forbidden,
	int,
	invalid,
	nul,
	obj,
	oneOf,
	opt,
	type SessionId,
	str,
	union,
	uuidv7,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { MANAGE, switchSchemas } from "@earendil-works/pi-roam/v1/harness";
import { SessionSearch } from "@earendil-works/pi-roam/v1/search";
import {
	callerKey,
	People,
	ServerRuntime,
	SessionAccess,
	thingServer,
	WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	SPEC_SWITCHES,
	SpecKind,
	type SpecProposalSummary,
	SpecToolsKind,
	type SpecVersionSummary,
} from "./contract.ts";
import { uiSpecPlugin } from "./plugin.ts";
import { buildSpecCanvasItems } from "./shared/spec-canvas.ts";
import { suggestContextQueries } from "./shared/spec-coverage.ts";
import { parseSpecYaml } from "./shared/spec-utils.ts";
import {
	analyzeCoverageFromState,
	buildAuditPrompt,
	buildContextMiningPrompt,
	compareVersionsState,
	computeProposalPreview,
	createInitialStoredSpec,
	createProposalState,
	decideProposalState,
	decideTopicState,
	EMPTY_STORED_AUDIT,
	EMPTY_STORED_CANVAS,
	EMPTY_STORED_SPEC,
	editStructuredState,
	generateListsFromState,
	loadProposalDetail,
	loadVersionDetail,
	migrateStateTo21,
	proposeDecisionState,
	recordCanvasBoardState,
	renderFlowFromState,
	renderWireframeFromState,
	reportFindingsState,
	reviewElementState,
	reviewSpecState,
	SpecLogicError,
	type StoredAuditState,
	type StoredCanvasBoard,
	type StoredCanvasState,
	type StoredSpecDecision,
	type StoredSpecFinding,
	type StoredSpecState,
	saveYamlState,
	updateFindingStatusState,
	validateSpecSource,
} from "./spec-logic.ts";

// Stored schemas intentionally omit bounds and regex patterns (Pi Roam data.md rule).
const StoredReviewEntrySchema = obj({
	id: str(),
	stage: oneOf("domain", "flows", "useCases", "screens", "actions"),
	status: oneOf("approved", "changes_requested"),
	comment: str(),
	createdAt: str(),
	documentHash: str(),
	versionId: opt(str()),
});

const StoredDocSchema = obj({
	yaml: str(),
	currentVersionId: union([str(), nul()]),
	reviewStatus: oneOf("draft", "approved", "changes_requested"),
	reviewComment: union([str(), nul()]),
	reviewHistory: arr(StoredReviewEntrySchema),
	updatedAt: str(),
});

const StoredVersionSchema = obj({
	id: str(),
	yaml: str(),
	documentHash: str(),
	createdAt: str(),
});

const StoredElementReviewSchema = obj({
	id: str(),
	versionId: str(),
	targetKey: str(),
	targetKind: str(),
	targetTitle: str(),
	reviewer: str(),
	decision: oneOf("approved", "changes_requested", "comment"),
	comment: str(),
	createdAt: str(),
});

const StoredProposalSourceSchema = obj({
	kind: oneOf("chat", "attachment"),
	sourceRef: str(),
	attachmentPath: opt(str()),
	locator: str(),
	evidence: str(),
	evidenceVerified: bool(),
	targetKeys: arr(str()),
});

const StoredProposalSchema = obj({
	id: str(),
	baseVersionId: union([str(), nul()]),
	yaml: str(),
	status: oneOf("proposed", "approved", "rejected"),
	summary: str(),
	impactSummary: str(),
	sources: arr(StoredProposalSourceSchema),
	assumptions: arr(str()),
	questions: arr(str()),
	createdAt: str(),
	decidedAt: union([str(), nul()]),
	decidedBy: union([str(), nul()]),
	appliedVersionId: union([str(), nul()]),
});

const StoredSpecSchema = obj({
	doc: StoredDocSchema,
	versions: arr(StoredVersionSchema),
	elementReviews: arr(StoredElementReviewSchema),
	proposals: arr(StoredProposalSchema),
});

const StoredPerspectiveSchema = oneOf(
	"exception_edge",
	"user_journey",
	"business_ops",
	"legal_compliance",
	"consistency",
);

const StoredFindingSchema = obj({
	id: str(),
	perspective: StoredPerspectiveSchema,
	severity: oneOf("blocker", "warning", "suggestion"),
	title: str(),
	detail: str(),
	missingFlowOrUseCase: str(),
	targetKeys: arr(str()),
	status: oneOf("open", "addressed", "dismissed"),
	resolutionNote: opt(str()),
	linkedDecisionId: opt(str()),
	linkedProposalId: opt(str()),
	createdVersionId: union([str(), nul()]),
	createdBy: str(),
	createdAt: str(),
	updatedAt: str(),
});

const StoredDecisionOptionSchema = obj({
	id: str(),
	label: str(),
	prosCons: str(),
});

const StoredDecisionSchema = obj({
	id: str(),
	perspective: StoredPerspectiveSchema,
	topic: str(),
	status: oneOf("open", "decided", "superseded"),
	question: str(),
	options: arr(StoredDecisionOptionSchema),
	recommendedOptionId: union([str(), nul()]),
	chosenOptionId: union([str(), nul()]),
	decisionSummary: str(),
	rationale: str(),
	targetKeys: arr(str()),
	sourceRef: str(),
	relatedFindingIds: arr(str()),
	relatedProposalId: union([str(), nul()]),
	proposedBy: str(),
	decidedBy: union([str(), nul()]),
	createdAt: str(),
	decidedAt: union([str(), nul()]),
});

const StoredAuditSchema = obj({
	findings: arr(StoredFindingSchema),
	decisions: arr(StoredDecisionSchema),
});

const StoredCanvasBoardSchema = obj({
	boardId: str(),
	workspaceId: str(),
	mode: oneOf("overview", "decisions"),
	title: str(),
	itemCount: int(),
	createdBy: str(),
	createdAt: str(),
});

const StoredCanvasStoreSchema = obj({
	canvasBoards: arr(StoredCanvasBoardSchema),
});

// Keep v1 untouched for live Pi Roam compatibility.
const SpecStore = uiSpecPlugin.thingValue(SpecKind, "store", {
	version: 1,
	schema: StoredSpecSchema,
	empty: EMPTY_STORED_SPEC,
});

// Keep v1 untouched for live Pi Roam compatibility.
const SpecAuditStore = uiSpecPlugin.thingValue(SpecKind, "audit", {
	version: 1,
	schema: StoredAuditSchema,
	empty: EMPTY_STORED_AUDIT,
});

// New v1 value storing exported specification Canvas boards.
const SpecCanvasStore = uiSpecPlugin.thingValue(SpecKind, "canvas", {
	version: 1,
	schema: StoredCanvasStoreSchema,
	empty: EMPTY_STORED_CANVAS,
});

const KNOWN_SWITCHES = new Set<string>([...SPEC_SWITCHES, MANAGE]);
export const SpecSwitches = uiSpecPlugin.thingValue(SpecToolsKind, "switches", {
	version: 4,
	schema: switchSchemas(SPEC_SWITCHES).Disabled,
	empty: [],
	migrate: (old) =>
		Array.isArray(old)
			? old.filter(
					(item): item is (typeof SPEC_SWITCHES)[number] | typeof MANAGE =>
						typeof item === "string" && KNOWN_SWITCHES.has(item),
				)
			: [],
});

function callerLabel(caller: Caller): string {
	switch (caller.kind) {
		case "person":
			return caller.person;
		case "agent":
			return `agent:${caller.session}`;
		case "server":
			return "server";
	}
}

function mapError<T>(run: () => T): T {
	try {
		return run();
	} catch (error) {
		if (error instanceof SpecLogicError) {
			throw invalid("args", error.message);
		}
		throw error;
	}
}

function clonePlain<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

function versionSummaries(state: StoredSpecState): SpecVersionSummary[] {
	return [...state.versions]
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
		.map(({ id, documentHash, createdAt }) => ({ id, documentHash, createdAt }));
}

function proposalSummaries(state: StoredSpecState): SpecProposalSummary[] {
	return [...state.proposals]
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
		.map(({ id, baseVersionId, status, summary, createdAt, decidedAt, decidedBy, appliedVersionId }) => ({
			id,
			baseVersionId,
			status,
			summary,
			createdAt,
			decidedAt,
			decidedBy,
			appliedVersionId,
		}));
}

function sortFindings(state: StoredAuditState): StoredSpecFinding[] {
	const rank: Record<StoredSpecFinding["severity"], number> = { blocker: 0, warning: 1, suggestion: 2 };
	return [...state.findings].sort((a, b) => {
		if (a.status !== b.status) {
			if (a.status === "open") return -1;
			if (b.status === "open") return 1;
		}
		if (rank[a.severity] !== rank[b.severity]) return rank[a.severity] - rank[b.severity];
		return b.updatedAt.localeCompare(a.updatedAt);
	});
}

function sortDecisions(state: StoredAuditState): StoredSpecDecision[] {
	return [...state.decisions].sort((a, b) => {
		if (a.status !== b.status) {
			if (a.status === "open") return -1;
			if (b.status === "open") return 1;
		}
		return (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt);
	});
}

function sortCanvasBoards(state: StoredCanvasState): StoredCanvasBoard[] {
	return [...state.canvasBoards].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export default defineFacet((host) => {
	serveToolSwitches(host, SpecToolsKind, SPEC_SWITCHES, SpecSwitches);
	thingServer(host, SpecKind, {
		values: [SpecStore, SpecAuditStore, SpecCanvasStore],
		making: async ({ thing, input }, ctx) => {
			if (!input.yaml) return;
			const initial = mapError(() => createInitialStoredSpec(input.yaml));
			await SpecStore.start(thing, initial, ctx);
		},
		implement: ({ thing, workspace, caller, self }) => {
			const store = SpecStore.at(self, thing);
			const auditStore = SpecAuditStore.at(self, thing);
			const canvasStore = SpecCanvasStore.at(self, thing);
			const runtime = self.registry(ServerRuntime);
			const actor = callerLabel(caller);

			const verifyPersonSessionSend = async (
				ctx: Parameters<Parameters<typeof runtime.value.host.root>[0]>[0],
				notSessionMessage: string,
			): Promise<{
				session: SessionId;
				personId: Extract<Caller, { kind: "person" }>["person"];
				personName: string;
			}> => {
				if (caller.kind !== "person") {
					throw invalid("args", "人による操作が必要です。");
				}
				const wsKind = (await ctx.get(WorkspaceKindOf, { workspace })).kind.value;
				if (wsKind !== SessionWorkspace.name) {
					throw invalid("args", notSessionMessage);
				}
				const named = await (await ctx.get(People, {})).named({ person: caller.person }, ctx);
				const personName = named?.name ?? "User";
				const session = workspace as unknown as SessionId;
				const principalKey = callerKey({ kind: "person", person: caller.person, name: personName });
				const access = (await ctx.get(SessionAccess, { session, callerKey: principalKey })).answer.value;
				if (!access || !access.ticks.includes("send")) {
					throw forbidden("このセッションのエージェントへメッセージを送信する権限がありません。");
				}
				return {
					session,
					personId: caller.person,
					personName,
				};
			};

			const dispatchToSession = async (
				session: SessionId,
				person: Extract<Caller, { kind: "person" }>["person"],
				personName: string,
				text: string,
				kindTag: string,
				ctx: Parameters<Parameters<typeof runtime.value.host.root>[0]>[0],
			) => {
				await runtime.value.host.root(
					async (root) =>
						(await root.get(SessionControl, { session })).send(
							{
								text,
								author: { kind: "person", person, name: personName },
								requestId: `${thing}:${kindTag}:${uuidv7()}`,
							},
							root,
						),
					ctx,
				);
			};

			return {
				doc: () => self.derive([store.value], ([state]) => state.doc),
				versions: () => self.derive([store.value], ([state]) => versionSummaries(state)),
				proposals: () => self.derive([store.value], ([state]) => proposalSummaries(state)),
				findings: () => self.derive([auditStore.value], ([state]) => sortFindings(state)),
				decisions: () => self.derive([auditStore.value], ([state]) => sortDecisions(state)),
				canvasBoards: () => self.derive([canvasStore.value], ([state]) => sortCanvasBoards(state)),

				loadDoc: async () => store.value.value.doc,
				validateYaml: async ({ yaml }) => validateSpecSource(store.value.value, yaml),
				analyzeCoverage: async ({ yaml }) => analyzeCoverageFromState(store.value.value, yaml),
				renderWireframe: async ({ yaml }) => mapError(() => renderWireframeFromState(store.value.value, yaml)),
				renderFlow: async (args) => mapError(() => renderFlowFromState(store.value.value, args)),
				generatedLists: async () => mapError(() => generateListsFromState(store.value.value)),
				loadVersion: async ({ versionId }) => mapError(() => loadVersionDetail(store.value.value, versionId)),
				compareVersions: async ({ fromVersionId, toVersionId }) =>
					mapError(() => compareVersionsState(store.value.value, fromVersionId, toVersionId)),
				previewProposal: async ({ baseVersionId, yaml }) =>
					mapError(() => computeProposalPreview(store.value.value, baseVersionId, yaml)),
				loadProposal: async ({ proposalId }) => mapError(() => loadProposalDetail(store.value.value, proposalId)),

				createProposal: async (args, ctx) => {
					let out:
						| {
								id: string;
								status: "proposed" | "approved" | "rejected";
								baseVersionId: string | null;
								changes: ReturnType<typeof createProposalState>["changes"];
						  }
						| undefined;
					await store.update((current) => {
						const result = mapError(() => createProposalState(current, args));
						out = {
							id: result.proposal.id,
							status: result.proposal.status,
							baseVersionId: result.proposal.baseVersionId,
							changes: result.changes,
						};
						return result.state;
					}, ctx);
					return out!;
				},

				reviewSpec: async ({ status, comment, stage, expectedUpdatedAt }, ctx) => {
					let out: StoredSpecState["doc"] | undefined;
					await store.update((current) => {
						const updated = mapError(() =>
							reviewSpecState(current, {
								status,
								comment,
								stage: stage ?? "screens",
								expectedUpdatedAt,
							}),
						);
						out = clonePlain(updated.doc);
						return updated;
					}, ctx);
					return out!;
				},

				reviewElement: async ({ versionId, targetKey, decision, comment }, ctx) => {
					let out: ReturnType<typeof reviewElementState>["review"] | undefined;
					await store.update((current) => {
						const result = mapError(() =>
							reviewElementState(current, {
								versionId,
								targetKey,
								decision,
								comment: comment ?? "",
								reviewer: actor,
							}),
						);
						out = clonePlain(result.review);
						return result.state;
					}, ctx);
					return out!;
				},

				reportFindings: async ({ findings }, ctx) => {
					let out: StoredSpecFinding[] = [];
					const currentSpec = clonePlain(store.value.value);
					await auditStore.update((current) => {
						const result = mapError(() => reportFindingsState(currentSpec, current, findings, actor));
						out = clonePlain(result.added);
						return result.state;
					}, ctx);
					return { added: out };
				},

				updateFindingStatus: async (args, ctx) => {
					let out: StoredSpecFinding | undefined;
					await auditStore.update((current) => {
						const result = mapError(() => updateFindingStatusState(current, args));
						out = clonePlain(result.finding);
						return result.state;
					}, ctx);
					return out!;
				},

				proposeDecision: async (args, ctx) => {
					let out: StoredSpecDecision | undefined;
					await auditStore.update((current) => {
						const result = mapError(() => proposeDecisionState(current, args, actor));
						out = clonePlain(result.decision);
						return result.state;
					}, ctx);
					return out!;
				},

				searchPastDiscussions: async ({ query, limit }, ctx) => {
					const specSnapshot = clonePlain(store.value.value);
					const auditSnapshot = clonePlain(auditStore.value.value);
					const parsed = specSnapshot.doc.yaml ? parseSpecYaml(specSnapshot.doc.yaml) : undefined;
					const spec = parsed?.spec && parsed.issues.length === 0 ? parsed.spec : undefined;
					const suggested = suggestContextQueries(spec, auditSnapshot.decisions, auditSnapshot.findings);
					const effectiveQuery = (query?.trim() || suggested[0] || "").trim();
					if (caller.kind !== "person" || !effectiveQuery) {
						return { available: false, query: effectiveQuery, hits: [] };
					}
					try {
						const hits = await runtime.value.host.root(
							async (root) =>
								(await root.get(SessionSearch, {})).search({ query: effectiveQuery, limit: limit ?? 10 }, root),
							ctx,
							{ principal: { kind: "person", person: caller.person, name: "User" } },
						);
						return {
							available: true,
							query: effectiveQuery,
							hits: hits.map((hit) => ({
								session: String(hit.session),
								conversation: String(hit.conversation),
								entry: Number(hit.entry),
								role: hit.role,
								messageAt: Number(hit.messageAt),
								snippet: hit.snippet,
								sessionTitle: hit.place.title,
							})),
						};
					} catch {
						return { available: false, query: effectiveQuery, hits: [] };
					}
				},

				exportCanvasBoard: async ({ mode, decisionId, title }, ctx) => {
					const specSnapshot = clonePlain(store.value.value);
					const auditSnapshot = clonePlain(auditStore.value.value);
					const parsed = specSnapshot.doc.yaml ? parseSpecYaml(specSnapshot.doc.yaml) : undefined;
					const spec = parsed?.spec && parsed.issues.length === 0 ? parsed.spec : undefined;
					const { boardTitle, items } = buildSpecCanvasItems({
						mode,
						spec,
						specTitle: spec?.title || "UI仕様書",
						findings: auditSnapshot.findings,
						decisions: auditSnapshot.decisions,
						decisionId,
					});
					const finalTitle = title?.trim() || boardTitle;
					const ws = await ctx.get(Workspace, { workspace });
					const maker = withTicks(ws, "make");
					if (!maker) {
						throw forbidden("この場所に Canvas ボードを作成する権限がありません。");
					}
					const { thing: boardId } = await maker.makeThing(
						{ kind: BoardKind.name, name: finalTitle, input: {} },
						ctx,
					);
					const boardRef = await ctx.get(BoardKind.contract, { workspace, thing: boardId });
					const drawer = withTicks(boardRef, "draw");
					if (!drawer) {
						throw forbidden("作成した Canvas ボードへ描画する権限がありません。");
					}
					await drawer.add({ items }, ctx);
					const record: StoredCanvasBoard = {
						boardId: String(boardId),
						workspaceId: String(workspace),
						mode,
						title: finalTitle,
						itemCount: items.length,
						createdBy: actor,
						createdAt: new Date().toISOString(),
					};
					await canvasStore.update((current) => recordCanvasBoardState(current, record), ctx);
					return { boardId: String(boardId), title: finalTitle, itemCount: items.length };
				},

				requestAudit: async ({ focus, stage, note }, ctx) => {
					const verified = await verifyPersonSessionSend(
						ctx,
						"AI 監査はセッション内で開いた仕様書から実行してください（チャット欄で @メンションして依頼することもできます）。",
					);
					const specSnapshot = clonePlain(store.value.value);
					const auditSnapshot = clonePlain(auditStore.value.value);
					const coverage = analyzeCoverageFromState(specSnapshot);
					const openFindingsCount = auditSnapshot.findings.filter((f) => f.status === "open").length;
					const decidedCount = auditSnapshot.decisions.filter((d) => d.status === "decided").length;
					const promptText = buildAuditPrompt({
						specId: thing,
						focus,
						stage,
						note,
						coverage,
						openFindingsCount,
						decidedCount,
					});
					await dispatchToSession(
						verified.session,
						verified.personId,
						verified.personName,
						promptText,
						"audit",
						ctx,
					);
					return { sent: true, sessionId: String(verified.session) };
				},

				requestContextMining: async ({ query, note }, ctx) => {
					const verified = await verifyPersonSessionSend(
						ctx,
						"会話履歴マイニングはセッション内で開いた仕様書から実行してください。",
					);
					const specSnapshot = clonePlain(store.value.value);
					const auditSnapshot = clonePlain(auditStore.value.value);
					const parsed = specSnapshot.doc.yaml ? parseSpecYaml(specSnapshot.doc.yaml) : undefined;
					const spec = parsed?.spec && parsed.issues.length === 0 ? parsed.spec : undefined;
					const suggestedQueries = suggestContextQueries(spec, auditSnapshot.decisions, auditSnapshot.findings);
					const decidedTopics = auditSnapshot.decisions.filter((d) => d.status === "decided").map((d) => d.topic);
					const openDecisionCount = auditSnapshot.decisions.filter((d) => d.status === "open").length;
					const promptText = buildContextMiningPrompt({
						specId: thing,
						specTitle: spec?.title || "UI仕様書",
						query,
						note,
						suggestedQueries,
						decidedTopics,
						openDecisionCount,
					});
					await dispatchToSession(
						verified.session,
						verified.personId,
						verified.personName,
						promptText,
						"mining",
						ctx,
					);
					return { sent: true, sessionId: String(verified.session) };
				},

				decideTopic: async (args, ctx) => {
					let out: StoredSpecDecision | undefined;
					await auditStore.update((current) => {
						const result = mapError(() => decideTopicState(current, args, actor));
						out = clonePlain(result.decision);
						return result.state;
					}, ctx);
					return out!;
				},

				updateYaml: async ({ yaml, expectedUpdatedAt }, ctx) => {
					let out: StoredSpecState["doc"] | undefined;
					await store.update((current) => {
						const updated = mapError(() => saveYamlState(current, yaml, expectedUpdatedAt));
						out = clonePlain(updated.doc);
						return updated;
					}, ctx);
					return out!;
				},

				editStructured: async ({ operationJson, expectedUpdatedAt }, ctx) => {
					let out: StoredSpecState["doc"] | undefined;
					await store.update((current) => {
						const updated = mapError(() => editStructuredState(current, operationJson, expectedUpdatedAt));
						out = clonePlain(updated.doc);
						return updated;
					}, ctx);
					return out!;
				},

				migrateTo21: async ({ expectedUpdatedAt }, ctx) => {
					let out: StoredSpecState["doc"] | undefined;
					await store.update((current) => {
						const updated = mapError(() => migrateStateTo21(current, expectedUpdatedAt));
						out = clonePlain(updated.doc);
						return updated;
					}, ctx);
					return out!;
				},

				decideProposal: async ({ proposalId, decision }, ctx) => {
					let result: ReturnType<typeof decideProposalState> | undefined;
					await store.update((current) => {
						result = mapError(() =>
							decideProposalState(current, {
								proposalId,
								decision,
								decidedBy: actor,
							}),
						);
						return result.state;
					}, ctx);
					const { proposal } = result!;
					return {
						id: proposal.id,
						status: proposal.status,
						appliedVersionId: proposal.appliedVersionId,
					};
				},
			};
		},
	});
});
