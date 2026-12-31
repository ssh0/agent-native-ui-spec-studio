// Pure domain transitions for UI Spec Studio storage (versions, reviews, proposals, migrations).
// Free of framework imports so server.ts and unit tests share exact semantics.

import { createHash, randomUUID } from "node:crypto";
import { parse, stringify } from "yaml";
import { flowToBpmnXml } from "./shared/bpmn-flow.ts";
import {
	AUDIT_LENSES,
	type AuditPerspective,
	analyzeSpecCoverage,
	type CoverageReport,
	type FindingSeverity,
} from "./shared/spec-coverage.ts";
import { EditOperationSchema, editSpec } from "./shared/spec-edit.ts";
import { generateSpecLists } from "./shared/spec-lists.ts";
import { migrateSpecTo21 } from "./shared/spec-migration.ts";
import { type ReviewEntry, SpecSchema, type SpecStage } from "./shared/spec-schema.ts";
import { parseSpecYaml, renderFlow, renderWireframe } from "./shared/spec-utils.ts";
import { diffSpecVersions, specTargets } from "./shared/spec-versions.ts";

export type StoredReviewStatus = "draft" | "approved" | "changes_requested";
export type StoredElementDecision = "approved" | "changes_requested" | "comment";
export type StoredProposalStatus = "proposed" | "approved" | "rejected";

export type StoredReviewEntry = {
	id: string;
	stage: SpecStage;
	status: "approved" | "changes_requested";
	comment: string;
	createdAt: string;
	documentHash: string;
	versionId?: string;
};

export type StoredDocState = {
	yaml: string;
	currentVersionId: string | null;
	reviewStatus: StoredReviewStatus;
	reviewComment: string | null;
	reviewHistory: StoredReviewEntry[];
	updatedAt: string;
};

export type StoredSpecVersion = {
	id: string;
	yaml: string;
	documentHash: string;
	createdAt: string;
};

export type StoredElementReview = {
	id: string;
	versionId: string;
	targetKey: string;
	targetKind: string;
	targetTitle: string;
	reviewer: string;
	decision: StoredElementDecision;
	comment: string;
	createdAt: string;
};

export type ProposalSourceInput = {
	kind: "chat" | "attachment";
	sourceRef: string;
	attachmentPath?: string;
	locator: string;
	evidence: string;
	targetKeys: string[];
};

export type StoredProposalSource = ProposalSourceInput & {
	evidenceVerified: boolean;
};

export type StoredSpecProposal = {
	id: string;
	baseVersionId: string | null;
	yaml: string;
	status: StoredProposalStatus;
	summary: string;
	impactSummary: string;
	sources: StoredProposalSource[];
	assumptions: string[];
	questions: string[];
	createdAt: string;
	decidedAt: string | null;
	decidedBy: string | null;
	appliedVersionId: string | null;
};

export type StoredSpecState = {
	doc: StoredDocState;
	versions: StoredSpecVersion[];
	elementReviews: StoredElementReview[];
	proposals: StoredSpecProposal[];
};

export type TargetChangeSummary = {
	change: "added" | "removed" | "changed";
	key: string;
	kind: string;
	id: string;
	parentId?: string;
	title: string;
	stage: SpecStage;
};

export type SpecErrorKind = "invalid" | "conflict" | "not_found";

export class SpecLogicError extends Error {
	readonly kind: SpecErrorKind;
	constructor(kind: SpecErrorKind, message: string) {
		super(message);
		this.name = "SpecLogicError";
		this.kind = kind;
	}
}

export const EMPTY_STORED_SPEC: StoredSpecState = {
	doc: {
		yaml: "",
		currentVersionId: null,
		reviewStatus: "draft",
		reviewComment: null,
		reviewHistory: [],
		updatedAt: "",
	},
	versions: [],
	elementReviews: [],
	proposals: [],
};

export const MAX_YAML_CHARS = 500_000;

export function hashYaml(yaml: string): string {
	return createHash("sha256").update(yaml).digest("hex");
}

function isValidYaml(yaml: string): boolean {
	const parsed = parseSpecYaml(yaml);
	return Boolean(parsed.spec) && parsed.issues.length === 0;
}

function parseValidYaml(yaml: string, prefix = "仕様の YAML が無効です") {
	const parsed = parseSpecYaml(yaml);
	if (!parsed.spec || parsed.issues.length > 0) {
		const details = parsed.issues.map((issue) => `${issue.path}: ${issue.message}`).join("; ");
		throw new SpecLogicError("invalid", `${prefix}: ${details}`);
	}
	return parsed.spec;
}

function toChangeSummaries(
	before: ReturnType<typeof parseValidYaml> | null,
	after: ReturnType<typeof parseValidYaml>,
): TargetChangeSummary[] {
	const changes = before
		? diffSpecVersions(before, after)
		: specTargets(after).map((target) => ({ change: "added" as const, target }));
	return changes.map(({ change, target }) => ({
		change,
		key: target.key,
		kind: target.kind,
		id: target.id,
		...(target.parentId !== undefined ? { parentId: target.parentId } : {}),
		title: target.title,
		stage: target.stage,
	}));
}

export function createInitialStoredSpec(initialYaml?: string, now = new Date().toISOString()): StoredSpecState {
	if (!initialYaml || !initialYaml.trim()) return structuredClone(EMPTY_STORED_SPEC);
	return saveYamlState(EMPTY_STORED_SPEC, initialYaml, undefined, now);
}

export function saveYamlState(
	state: StoredSpecState,
	yaml: string,
	expectedUpdatedAt?: string,
	now = new Date().toISOString(),
): StoredSpecState {
	if (yaml.length > MAX_YAML_CHARS) {
		throw new SpecLogicError("invalid", "YAMLファイルは500KB以下にしてください。");
	}
	if (expectedUpdatedAt !== undefined && state.doc.updatedAt !== expectedUpdatedAt) {
		throw new SpecLogicError("conflict", "別の編集が保存されました。仕様を読み直してください。");
	}
	const parsed = parseSpecYaml(yaml);
	if (parsed.spec && parsed.issues.length > 0) {
		throw new SpecLogicError("invalid", parsed.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
	}
	if (state.doc.yaml === yaml && state.doc.updatedAt !== "") {
		return state;
	}
	const valid = Boolean(parsed.spec) && parsed.issues.length === 0;
	const newVersion: StoredSpecVersion | null = valid
		? { id: randomUUID(), yaml, documentHash: hashYaml(yaml), createdAt: now }
		: null;
	return {
		...state,
		doc: {
			yaml,
			currentVersionId: newVersion?.id ?? null,
			reviewStatus: "draft",
			reviewComment: null,
			reviewHistory: state.doc.reviewHistory,
			updatedAt: now,
		},
		versions: newVersion ? [...state.versions, newVersion] : state.versions,
	};
}

export function editStructuredState(
	state: StoredSpecState,
	operationJson: string,
	expectedUpdatedAt?: string,
	now = new Date().toISOString(),
): StoredSpecState {
	if (!state.doc.yaml) {
		throw new SpecLogicError("not_found", "仕様が保存されていません。");
	}
	if (expectedUpdatedAt !== undefined && state.doc.updatedAt !== expectedUpdatedAt) {
		throw new SpecLogicError("conflict", "別の編集が保存されました。仕様を読み直してください。");
	}
	let rawOp: unknown;
	try {
		rawOp = JSON.parse(operationJson);
	} catch {
		throw new SpecLogicError("invalid", "編集操作 JSON を読み取れませんでした。");
	}
	const opParsed = EditOperationSchema.safeParse(rawOp);
	if (!opParsed.success) {
		throw new SpecLogicError("invalid", opParsed.error.issues.map((i) => i.message).join("; "));
	}
	const currentSpec = SpecSchema.parse(parse(state.doc.yaml));
	const nextYaml = stringify(editSpec(currentSpec, opParsed.data));
	return saveYamlState(state, nextYaml, state.doc.updatedAt, now);
}

export function migrateStateTo21(
	state: StoredSpecState,
	expectedUpdatedAt: string,
	now = new Date().toISOString(),
): StoredSpecState {
	if (!state.doc.yaml) {
		throw new SpecLogicError("not_found", "保存済みの仕様がありません。");
	}
	const parsed = parseSpecYaml(state.doc.yaml);
	if (!parsed.spec || parsed.issues.length > 0) {
		const details = parsed.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n");
		throw new SpecLogicError("invalid", `移行前に仕様の検証エラーを解決してください。\n${details}`);
	}
	const migrated = migrateSpecTo21(parsed.spec);
	if (!migrated.spec || migrated.issues.length > 0) {
		const details = migrated.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n");
		throw new SpecLogicError("invalid", `移行できません。\n${details}`);
	}
	const nextYaml = stringify(migrated.spec);
	return saveYamlState(state, nextYaml, expectedUpdatedAt, now);
}

export function reviewSpecState(
	state: StoredSpecState,
	input: {
		status: "approved" | "changes_requested";
		comment?: string;
		stage: SpecStage;
		expectedUpdatedAt?: string;
	},
	now = new Date().toISOString(),
): StoredSpecState {
	if (!state.doc.yaml) {
		throw new SpecLogicError("not_found", "仕様が保存されていません。");
	}
	if (input.expectedUpdatedAt && state.doc.updatedAt !== input.expectedUpdatedAt) {
		throw new SpecLogicError("conflict", "仕様が更新されています。読み直してからレビューしてください。");
	}
	if (!isValidYaml(state.doc.yaml)) {
		throw new SpecLogicError("invalid", "検証エラーのある仕様はレビューできません。");
	}
	const entry: ReviewEntry = {
		id: randomUUID(),
		status: input.status,
		comment: input.comment ?? "",
		stage: input.stage,
		createdAt: now,
		documentHash: hashYaml(state.doc.yaml),
		...(state.doc.currentVersionId ? { versionId: state.doc.currentVersionId } : {}),
	};
	return {
		...state,
		doc: {
			...state.doc,
			reviewStatus: input.status,
			reviewComment: input.comment ?? null,
			reviewHistory: [...state.doc.reviewHistory, entry],
			updatedAt: now,
		},
	};
}

export function reviewElementState(
	state: StoredSpecState,
	input: {
		versionId: string;
		targetKey: string;
		decision: StoredElementDecision;
		comment: string;
		reviewer: string;
	},
	now = new Date().toISOString(),
): { state: StoredSpecState; review: StoredElementReview } {
	const version = state.versions.find((v) => v.id === input.versionId);
	if (!version) {
		throw new SpecLogicError("not_found", "指定された版は見つかりません。");
	}
	const spec = parseValidYaml(version.yaml, "保存版をレビューできません");
	const target = specTargets(spec).find((item) => item.key === input.targetKey);
	if (!target) {
		throw new SpecLogicError("not_found", "この版に対象要素がありません。");
	}
	if (input.decision === "comment" && !input.comment.trim()) {
		throw new SpecLogicError("invalid", "コメントを入力してください。");
	}
	const review: StoredElementReview = {
		id: randomUUID(),
		versionId: input.versionId,
		targetKey: input.targetKey,
		targetKind: target.kind,
		targetTitle: target.title,
		reviewer: input.reviewer,
		decision: input.decision,
		comment: input.comment,
		createdAt: now,
	};
	return {
		state: { ...state, elementReviews: [...state.elementReviews, review] },
		review,
	};
}

export function computeProposalPreview(
	state: StoredSpecState,
	baseVersionId: string | null,
	yaml: string,
): { baseVersionId: string | null; changes: TargetChangeSummary[] } {
	const currentVersionId = state.doc.currentVersionId;
	if (currentVersionId !== baseVersionId || (baseVersionId === null && state.doc.yaml !== "")) {
		throw new SpecLogicError("conflict", "基準版が現在の仕様と一致しません。仕様を読み直してください。");
	}
	const base = baseVersionId ? state.versions.find((v) => v.id === baseVersionId) : undefined;
	if (baseVersionId && !base) {
		throw new SpecLogicError("not_found", "基準版が見つかりません。");
	}
	const before = base ? parseValidYaml(base.yaml, "基準版の YAML が無効です") : null;
	const after = parseValidYaml(yaml, "仕様案の YAML が無効です");
	if (!base && after.version !== "2.0") {
		throw new SpecLogicError("invalid", "最初の仕様案は 2.0 YAML にしてください。");
	}
	return { baseVersionId, changes: toChangeSummaries(before, after) };
}

export function createProposalState(
	state: StoredSpecState,
	input: {
		baseVersionId: string | null;
		yaml: string;
		summary: string;
		impactSummary: string;
		sources: ProposalSourceInput[];
		assumptions: string[];
		questions: string[];
	},
	now = new Date().toISOString(),
): { state: StoredSpecState; proposal: StoredSpecProposal; changes: TargetChangeSummary[] } {
	const currentVersionId = state.doc.currentVersionId;
	if (currentVersionId !== input.baseVersionId || (input.baseVersionId === null && state.doc.yaml !== "")) {
		throw new SpecLogicError("conflict", "基準版が現在の仕様と一致しません。仕様を読み直してください。");
	}
	const base = input.baseVersionId ? state.versions.find((v) => v.id === input.baseVersionId) : undefined;
	if (input.baseVersionId && !base) {
		throw new SpecLogicError("not_found", "基準版が見つかりません。");
	}
	const before = base ? parseValidYaml(base.yaml, "基準版の YAML が無効です") : null;
	const after = parseValidYaml(input.yaml, "仕様案の YAML が無効です");
	if (base && base.yaml === input.yaml) {
		throw new SpecLogicError("invalid", "仕様案に変更がありません。");
	}
	if (!base && after.version !== "2.0") {
		throw new SpecLogicError("invalid", "最初の仕様案は 2.0 YAML にしてください。");
	}
	const changes = toChangeSummaries(before, after);
	if (changes.length === 0) {
		throw new SpecLogicError("invalid", "安定 ID による差分がありません。変更内容を確認してください。");
	}
	const changedKeys = new Set(changes.map((c) => c.key));
	const hasUnknownTarget = input.sources.some((s) => s.targetKeys.some((k) => !changedKeys.has(k)));
	const hasUncoveredChange = changes.some((c) => !input.sources.some((s) => s.targetKeys.includes(c.key)));
	if (hasUnknownTarget || hasUncoveredChange) {
		throw new SpecLogicError("invalid", "すべての変更要素に有効な出典を対応付けてください。");
	}
	const sources: StoredProposalSource[] = input.sources.map((source) => ({
		...source,
		// Pi Roam v1 does not expose transcript message bodies to plugins for server-side exact-match verification.
		evidenceVerified: false,
	}));
	const proposal: StoredSpecProposal = {
		id: randomUUID(),
		baseVersionId: input.baseVersionId,
		yaml: input.yaml,
		status: "proposed",
		summary: input.summary,
		impactSummary: input.impactSummary,
		sources,
		assumptions: input.assumptions,
		questions: input.questions,
		createdAt: now,
		decidedAt: null,
		decidedBy: null,
		appliedVersionId: null,
	};
	return {
		state: { ...state, proposals: [...state.proposals, proposal] },
		proposal,
		changes,
	};
}

export function loadProposalDetail(state: StoredSpecState, proposalId: string) {
	const proposal = state.proposals.find((p) => p.id === proposalId);
	if (!proposal) {
		throw new SpecLogicError("not_found", "仕様案が見つかりません。");
	}
	const base = proposal.baseVersionId ? state.versions.find((v) => v.id === proposal.baseVersionId) : undefined;
	if (proposal.baseVersionId && !base) {
		throw new SpecLogicError("not_found", "仕様案の基準版が見つかりません。");
	}
	const after = parseValidYaml(proposal.yaml, "仕様案の YAML が無効です");
	const before = base ? parseValidYaml(base.yaml, "基準版の YAML が無効です") : null;
	const changes = toChangeSummaries(before, after);
	const currentVersionId = state.doc.currentVersionId;
	const stale =
		currentVersionId !== proposal.baseVersionId || (proposal.baseVersionId === null && state.doc.yaml !== "");
	return {
		...proposal,
		baseYaml: base?.yaml ?? "",
		changes,
		currentVersionId,
		stale,
	};
}

export function decideProposalState(
	state: StoredSpecState,
	input: {
		proposalId: string;
		decision: "approved" | "rejected";
		decidedBy: string;
	},
	now = new Date().toISOString(),
): { state: StoredSpecState; proposal: StoredSpecProposal } {
	const index = state.proposals.findIndex((p) => p.id === input.proposalId);
	if (index < 0) {
		throw new SpecLogicError("not_found", "仕様案が見つかりません。");
	}
	const proposal = state.proposals[index]!;
	if (proposal.status !== "proposed") {
		throw new SpecLogicError("conflict", "この仕様案はすでに判断済みです。");
	}
	let nextState = state;
	let appliedVersionId: string | null = null;
	if (input.decision === "approved") {
		const stale =
			state.doc.currentVersionId !== proposal.baseVersionId ||
			(proposal.baseVersionId === null && state.doc.yaml !== "");
		if (stale) {
			throw new SpecLogicError(
				"conflict",
				"基準版より仕様が変更されました。新しい版から仕様案を作り直してください。",
			);
		}
		parseValidYaml(proposal.yaml, "仕様案の YAML が無効です");
		const version: StoredSpecVersion = {
			id: randomUUID(),
			yaml: proposal.yaml,
			documentHash: hashYaml(proposal.yaml),
			createdAt: now,
		};
		appliedVersionId = version.id;
		nextState = {
			...nextState,
			doc: {
				yaml: proposal.yaml,
				currentVersionId: version.id,
				reviewStatus: "draft",
				reviewComment: null,
				reviewHistory: nextState.doc.reviewHistory,
				updatedAt: now,
			},
			versions: [...nextState.versions, version],
		};
	}
	const updatedProposal: StoredSpecProposal = {
		...proposal,
		status: input.decision,
		decidedAt: now,
		decidedBy: input.decidedBy,
		appliedVersionId,
	};
	const proposals = [...nextState.proposals];
	proposals[index] = updatedProposal;
	return {
		state: { ...nextState, proposals },
		proposal: updatedProposal,
	};
}

export function validateSpecSource(state: StoredSpecState, yaml?: string) {
	const source = yaml ?? state.doc.yaml;
	if (!source) {
		return {
			valid: false,
			issues: [{ path: "", message: "仕様の骨格がまだありません。チャットでプロダクトを説明してください。" }],
		};
	}
	const parsed = parseSpecYaml(source);
	return { valid: parsed.issues.length === 0 && Boolean(parsed.spec), issues: parsed.issues };
}

export function renderWireframeFromState(state: StoredSpecState, yaml?: string) {
	const source = yaml ?? state.doc.yaml;
	if (!source) {
		throw new SpecLogicError("not_found", "仕様の骨格がまだありません。チャットでプロダクトを説明してください。");
	}
	const spec = parseValidYaml(source, "仕様の形式・参照エラーを修正してから描画してください");
	return { format: "html" as const, html: renderWireframe(spec) };
}

export function renderFlowFromState(
	state: StoredSpecState,
	input: { kind?: "flows" | "screens" | "useCases" | "states"; selectedId?: string; yaml?: string },
) {
	const source = input.yaml ?? state.doc.yaml;
	if (!source) {
		throw new SpecLogicError("not_found", "仕様の骨格がまだありません。チャットでプロダクトを説明してください。");
	}
	const spec = parseValidYaml(source, "仕様の形式・参照エラーを修正してから描画してください");
	const kind = input.kind ?? "screens";
	if (kind === "flows") {
		const flows = input.selectedId ? spec.flows.filter((f) => f.id === input.selectedId) : spec.flows;
		if (input.selectedId && flows.length === 0) {
			throw new SpecLogicError("not_found", "指定した業務フローは存在しません。");
		}
		return {
			format: "bpmn" as const,
			diagrams: flows.map((flow) => ({ id: flow.id, xml: flowToBpmnXml(spec, flow) })),
		};
	}
	return {
		format: "mermaid" as const,
		mermaid: renderFlow(spec, kind, input.selectedId),
	};
}

export function generateListsFromState(state: StoredSpecState) {
	if (!state.doc.yaml) {
		throw new SpecLogicError("not_found", "保存済みの仕様がありません。");
	}
	const spec = parseValidYaml(
		state.doc.yaml,
		"保存済みの仕様に検証エラーがあります。修正してから一覧を生成してください",
	);
	const lists = generateSpecLists(spec);
	return {
		screensJson: JSON.stringify(lists.screens),
		itemsJson: JSON.stringify(lists.items),
		updatedAt: state.doc.updatedAt,
	};
}

export function loadVersionDetail(state: StoredSpecState, versionId: string) {
	const version = state.versions.find((v) => v.id === versionId);
	if (!version) {
		throw new SpecLogicError("not_found", "指定された版は見つかりません。");
	}
	parseValidYaml(version.yaml, "保存版を読み取れません");
	const feedback = state.elementReviews.filter((item) => item.versionId === versionId);
	return {
		id: version.id,
		yaml: version.yaml,
		documentHash: version.documentHash,
		createdAt: version.createdAt,
		current: state.doc.currentVersionId === versionId,
		feedback,
	};
}

export function compareVersionsState(state: StoredSpecState, fromVersionId: string, toVersionId: string) {
	const before = state.versions.find((v) => v.id === fromVersionId);
	const after = state.versions.find((v) => v.id === toVersionId);
	if (!before || !after) {
		throw new SpecLogicError("not_found", "比較する版が見つかりません。");
	}
	const left = parseValidYaml(before.yaml, "保存版を比較できません");
	const right = parseValidYaml(after.yaml, "保存版を比較できません");
	return {
		fromVersionId,
		toVersionId,
		changes: toChangeSummaries(left, right),
	};
}

export type StoredFindingStatus = "open" | "addressed" | "dismissed";
export type StoredDecisionStatus = "open" | "decided" | "superseded";

export type StoredSpecFinding = {
	id: string;
	perspective: AuditPerspective;
	severity: FindingSeverity;
	title: string;
	detail: string;
	missingFlowOrUseCase: string;
	targetKeys: string[];
	status: StoredFindingStatus;
	resolutionNote?: string;
	linkedDecisionId?: string;
	linkedProposalId?: string;
	createdVersionId: string | null;
	createdBy: string;
	createdAt: string;
	updatedAt: string;
};

export type StoredDecisionOption = {
	id: string;
	label: string;
	prosCons: string;
};

export type StoredSpecDecision = {
	id: string;
	perspective: AuditPerspective;
	topic: string;
	status: StoredDecisionStatus;
	question: string;
	options: StoredDecisionOption[];
	recommendedOptionId: string | null;
	chosenOptionId: string | null;
	decisionSummary: string;
	rationale: string;
	targetKeys: string[];
	sourceRef: string;
	relatedFindingIds: string[];
	relatedProposalId: string | null;
	proposedBy: string;
	decidedBy: string | null;
	createdAt: string;
	decidedAt: string | null;
};

export type StoredAuditState = {
	findings: StoredSpecFinding[];
	decisions: StoredSpecDecision[];
};

export const EMPTY_STORED_AUDIT: StoredAuditState = {
	findings: [],
	decisions: [],
};

export function analyzeCoverageFromState(state: StoredSpecState, yaml?: string): CoverageReport {
	const source = yaml ?? state.doc.yaml;
	if (!source) {
		return {
			valid: false,
			metrics: {
				flowStepsTotal: 0,
				flowStepsLinkedToUseCase: 0,
				useCasesTotal: 0,
				useCasesLinkedFromFlow: 0,
				useCasesWithExceptionBranch: 0,
				actorsTotal: 0,
				actorsInUseCases: 0,
				externalSystemsTotal: 0,
				externalSystemsInFlows: 0,
				screensTotal: 0,
				screensWithStateFlow: 0,
				deadEndScreenIds: [],
				requiredFieldsTotal: 0,
			},
			domainSignals: [],
			gaps: [],
			auditLenses: AUDIT_LENSES,
		};
	}
	const parsed = parseSpecYaml(source);
	if (!parsed.spec || parsed.issues.length > 0) {
		return {
			valid: false,
			metrics: {
				flowStepsTotal: 0,
				flowStepsLinkedToUseCase: 0,
				useCasesTotal: 0,
				useCasesLinkedFromFlow: 0,
				useCasesWithExceptionBranch: 0,
				actorsTotal: 0,
				actorsInUseCases: 0,
				externalSystemsTotal: 0,
				externalSystemsInFlows: 0,
				screensTotal: 0,
				screensWithStateFlow: 0,
				deadEndScreenIds: [],
				requiredFieldsTotal: 0,
			},
			domainSignals: [],
			gaps: [],
			auditLenses: AUDIT_LENSES,
		};
	}
	return analyzeSpecCoverage(parsed.spec);
}

export function reportFindingsState(
	specState: StoredSpecState,
	auditState: StoredAuditState,
	inputs: Array<{
		perspective: AuditPerspective;
		severity: FindingSeverity;
		title: string;
		detail: string;
		missingFlowOrUseCase?: string;
		targetKeys: string[];
	}>,
	createdBy: string,
	now = new Date().toISOString(),
): { state: StoredAuditState; added: StoredSpecFinding[] } {
	if (!inputs.length) {
		throw new SpecLogicError("invalid", "登録する指摘を1件以上指定してください。");
	}
	const findings = [...auditState.findings];
	const added: StoredSpecFinding[] = [];
	for (const input of inputs) {
		const title = input.title.trim();
		const detail = input.detail.trim();
		const targetKeys = [...new Set(input.targetKeys.map((k) => k.trim()).filter(Boolean))];
		if (!title || !detail || !targetKeys.length) {
			throw new SpecLogicError("invalid", "指摘にはタイトル・詳細・対象キー（または spec:root）が必要です。");
		}
		const missingFlowOrUseCase = (input.missingFlowOrUseCase ?? "").trim();
		const existingIndex = findings.findIndex(
			(item) => item.status === "open" && item.perspective === input.perspective && item.title === title,
		);
		if (existingIndex >= 0) {
			const current = findings[existingIndex]!;
			const updated: StoredSpecFinding = {
				...current,
				severity: input.severity,
				detail,
				missingFlowOrUseCase: missingFlowOrUseCase || current.missingFlowOrUseCase,
				targetKeys: [...new Set([...current.targetKeys, ...targetKeys])],
				updatedAt: now,
			};
			findings[existingIndex] = updated;
			added.push(updated);
			continue;
		}
		const created: StoredSpecFinding = {
			id: randomUUID(),
			perspective: input.perspective,
			severity: input.severity,
			title,
			detail,
			missingFlowOrUseCase,
			targetKeys,
			status: "open",
			createdVersionId: specState.doc.currentVersionId,
			createdBy,
			createdAt: now,
			updatedAt: now,
		};
		findings.push(created);
		added.push(created);
	}
	return { state: { ...auditState, findings }, added };
}

export function updateFindingStatusState(
	auditState: StoredAuditState,
	input: {
		findingId: string;
		status: StoredFindingStatus;
		resolutionNote?: string;
		linkedDecisionId?: string;
		linkedProposalId?: string;
	},
	now = new Date().toISOString(),
): { state: StoredAuditState; finding: StoredSpecFinding } {
	const index = auditState.findings.findIndex((item) => item.id === input.findingId);
	if (index < 0) {
		throw new SpecLogicError("not_found", "指定された指摘は見つかりません。");
	}
	const current = auditState.findings[index]!;
	const updated: StoredSpecFinding = {
		...current,
		status: input.status,
		resolutionNote: input.resolutionNote !== undefined ? input.resolutionNote.trim() : current.resolutionNote,
		linkedDecisionId: input.linkedDecisionId ?? current.linkedDecisionId,
		linkedProposalId: input.linkedProposalId ?? current.linkedProposalId,
		updatedAt: now,
	};
	const findings = [...auditState.findings];
	findings[index] = updated;
	return { state: { ...auditState, findings }, finding: updated };
}

export function proposeDecisionState(
	auditState: StoredAuditState,
	input: {
		perspective: AuditPerspective;
		topic: string;
		question: string;
		options: StoredDecisionOption[];
		recommendedOptionId: string | null;
		targetKeys: string[];
		sourceRef?: string;
		relatedFindingIds?: string[];
	},
	proposedBy: string,
	now = new Date().toISOString(),
): { state: StoredAuditState; decision: StoredSpecDecision } {
	const topic = input.topic.trim();
	const question = input.question.trim();
	if (!topic || !question) {
		throw new SpecLogicError("invalid", "論点名と確認したい質問は必須です。");
	}
	if (input.options.length < 2) {
		throw new SpecLogicError("invalid", "決定論点には比較可能な選択肢を2件以上指定してください。");
	}
	const optionIds = new Set<string>();
	const options: StoredDecisionOption[] = input.options.map((opt) => {
		const id = opt.id.trim();
		const label = opt.label.trim();
		const prosCons = opt.prosCons.trim();
		if (!id || !label || !prosCons) {
			throw new SpecLogicError("invalid", "各選択肢には id・ラベル・利点/欠点が必要です。");
		}
		if (optionIds.has(id)) {
			throw new SpecLogicError("invalid", `選択肢IDが重複しています: ${id}`);
		}
		optionIds.add(id);
		return { id, label, prosCons };
	});
	if (input.recommendedOptionId !== null && !optionIds.has(input.recommendedOptionId)) {
		throw new SpecLogicError("invalid", `推奨選択肢IDが選択肢に存在しません: ${input.recommendedOptionId}`);
	}
	const targetKeys = [...new Set(input.targetKeys.map((k) => k.trim()).filter(Boolean))];
	if (!targetKeys.length) {
		throw new SpecLogicError("invalid", "対象キー（または spec:root）を1件以上指定してください。");
	}
	const decision: StoredSpecDecision = {
		id: randomUUID(),
		perspective: input.perspective,
		topic,
		status: "open",
		question,
		options,
		recommendedOptionId: input.recommendedOptionId,
		chosenOptionId: null,
		decisionSummary: "",
		rationale: "",
		targetKeys,
		sourceRef: (input.sourceRef ?? "").trim(),
		relatedFindingIds: [...new Set((input.relatedFindingIds ?? []).filter(Boolean))],
		relatedProposalId: null,
		proposedBy,
		decidedBy: null,
		createdAt: now,
		decidedAt: null,
	};
	return {
		state: { ...auditState, decisions: [...auditState.decisions, decision] },
		decision,
	};
}

export function decideTopicState(
	auditState: StoredAuditState,
	input: {
		decisionId: string;
		status: "decided" | "superseded";
		chosenOptionId: string | null;
		decisionSummary: string;
		rationale: string;
		relatedProposalId?: string;
		resolveRelatedFindings?: boolean;
	},
	decidedBy: string,
	now = new Date().toISOString(),
): { state: StoredAuditState; decision: StoredSpecDecision } {
	const index = auditState.decisions.findIndex((item) => item.id === input.decisionId);
	if (index < 0) {
		throw new SpecLogicError("not_found", "指定された決定論点は見つかりません。");
	}
	const current = auditState.decisions[index]!;
	if (input.chosenOptionId !== null && !current.options.some((opt) => opt.id === input.chosenOptionId)) {
		throw new SpecLogicError("invalid", `選択されたオプションIDが選択肢に存在しません: ${input.chosenOptionId}`);
	}
	const decisionSummary = input.decisionSummary.trim();
	const rationale = input.rationale.trim();
	if (!decisionSummary || !rationale) {
		throw new SpecLogicError("invalid", "決定内容の要約と判断理由（rationale）は必須です。");
	}
	const updated: StoredSpecDecision = {
		...current,
		status: input.status,
		chosenOptionId: input.chosenOptionId,
		decisionSummary,
		rationale,
		relatedProposalId: input.relatedProposalId ?? current.relatedProposalId,
		decidedBy,
		decidedAt: now,
	};
	const decisions = [...auditState.decisions];
	decisions[index] = updated;

	let findings = auditState.findings;
	if (input.status === "decided" && input.resolveRelatedFindings !== false && current.relatedFindingIds.length > 0) {
		const targetIds = new Set(current.relatedFindingIds);
		findings = auditState.findings.map((finding) =>
			targetIds.has(finding.id) && finding.status === "open"
				? {
						...finding,
						status: "addressed" as const,
						linkedDecisionId: updated.id,
						resolutionNote: finding.resolutionNote || `決定事項「${updated.topic}」で合意`,
						updatedAt: now,
					}
				: finding,
		);
	}
	return { state: { findings, decisions }, decision: updated };
}

export function buildAuditPrompt(input: {
	specId: string;
	focus: "all" | "exception_edge" | "user_journey" | "business_ops" | "legal_compliance";
	stage?: SpecStage;
	note?: string;
	coverage: CoverageReport;
	openFindingsCount: number;
	decidedCount: number;
}): string {
	const focusLabels: Record<typeof input.focus, string> = {
		all: "全観点（例外・エッジケース / ユーザ視点 / 業務・運用視点 / 法的・権限・コンプライアンス）",
		exception_edge: "例外・エッジケース",
		user_journey: "ユーザ視点で抜けている業務・ユースケース",
		business_ops: "業務・運用視点で抜けている業務・ユースケース",
		legal_compliance: "法的・権限・コンプライアンス視点で抜けている業務・ユースケース",
	};
	const signals =
		input.coverage.domainSignals.length > 0
			? input.coverage.domainSignals.map((s) => `${s.label} (${s.matchedTerms.slice(0, 4).join(", ")})`).join(" / ")
			: "（特記事項なし／汎用観点で確認）";
	const lenses =
		input.focus === "all" ? AUDIT_LENSES : AUDIT_LENSES.filter((lens) => lens.perspective === input.focus);
	const lensLines = lenses.map((lens) => `- ${lens.subagentName}（${lens.label}）: ${lens.focusPoints.join(" / ")}`);
	return [
		`UI 仕様書（spec: \`${input.specId}\`）のヌケモレ・整合性監査を実行してください。`,
		`- 監査対象観点: ${focusLabels[input.focus]}`,
		input.stage ? `- 優先確認ステージ: ${input.stage}` : "",
		input.note?.trim() ? `- ユーザーからの補足・懸念: ${input.note.trim()}` : "",
		`- 現在の静的カバレッジ: 業務ステップUC紐付 ${input.coverage.metrics.flowStepsLinkedToUseCase}/${input.coverage.metrics.flowStepsTotal}、UC例外分岐 ${input.coverage.metrics.useCasesWithExceptionBranch}/${input.coverage.metrics.useCasesTotal}、静的ギャップ ${input.coverage.gaps.length} 件`,
		`- 検出されたドメインシグナル: ${signals}`,
		`- 既存の未対応指摘: ${input.openFindingsCount} 件 / 決定済み事項: ${input.decidedCount} 件`,
		"",
		"### 実行手順",
		`1. \`studio__ui_spec__spec__load\` / \`coverage\` / \`findings\`（action: "list"）/ \`decisions\`（action: "list"）で spec \`${input.specId}\` の最新仕様と既存決定を確認する（決定済み事項との矛盾も必ず確認）。`,
		input.focus === "all"
			? "2. `pi__subagents__tools__spawn` が利用可能な場合は、以下の4観点ごとに `once: true` と JSON `schema` 付きで並列サブエージェントを起動し、単一プロンプトでの見落としを防ぐ（利用不可の場合は直接実行）:"
			: "2. 以下の重点観点に沿って、現行仕様で欠落している業務フロー・ユースケース・例外処理・法的要件を深掘りする:",
		...lensLines,
		'3. 発見したヌケモレは `studio__ui_spec__spec__findings`（`action: "report"`）で登録する。各指摘には必ず `missingFlowOrUseCase` に「補うべき業務フローまたはユースケースの具体案」を記載し、全体欠落は `targetKeys: ["spec:root"]` を使う。',
		'4. 方針判断が必要な重要な未決論点は `studio__ui_spec__spec__decisions`（`action: "propose"`）で2案以上の選択肢＋利点/欠点＋推奨案を登録し、最重要な論点を `pi__things__workspace__ask` の選択カードでユーザーへ質問する。',
		"5. ユーザーが質問に回答したら、正規YAMLを直接編集せず `proposal_preview` + `proposal_create` で仕様案を起票する（決定の確定と仕様案の承認は人間専用）。",
	]
		.filter(Boolean)
		.join("\n");
}

// ---------- Plan C: Context Mining & Canvas Board Records ----------

export type StoredCanvasBoard = {
	boardId: string;
	workspaceId: string;
	mode: "overview" | "decisions";
	title: string;
	itemCount: number;
	createdBy: string;
	createdAt: string;
};

export type StoredCanvasState = {
	canvasBoards: StoredCanvasBoard[];
};

export const EMPTY_STORED_CANVAS: StoredCanvasState = {
	canvasBoards: [],
};

const MAX_CANVAS_BOARDS = 20;

export function recordCanvasBoardState(canvasState: StoredCanvasState, entry: StoredCanvasBoard): StoredCanvasState {
	const deduped = canvasState.canvasBoards.filter((item) => item.boardId !== entry.boardId);
	return {
		canvasBoards: [entry, ...deduped].slice(0, MAX_CANVAS_BOARDS),
	};
}

export function buildContextMiningPrompt(input: {
	specId: string;
	specTitle: string;
	query?: string;
	note?: string;
	suggestedQueries: string[];
	decidedTopics: string[];
	openDecisionCount: number;
}): string {
	const q = input.query?.trim();
	const queries = q ? [q, ...input.suggestedQueries.filter((item) => item !== q)] : input.suggestedQueries;
	return [
		`UI 仕様書「${input.specTitle}」（spec: \`${input.specId}\`）について、過去の会話履歴（コンパクション・ハンドオフ前を含む）から未記録の決定事項・前提・矛盾をマイニングしてください。`,
		q ? `- 重点検索キーワード: ${q}` : "",
		input.note?.trim() ? `- ユーザーからの補足: ${input.note.trim()}` : "",
		queries.length > 0 ? `- 推奨検索キーワード候補: ${queries.slice(0, 6).join(" / ")}` : "",
		`- 既存の決定済み事項: ${input.decidedTopics.length} 件 / 未決論点: ${input.openDecisionCount} 件`,
		input.decidedTopics.length > 0 ? `  例: ${input.decidedTopics.slice(0, 5).join(" / ")}` : "",
		"",
		"### 実行手順",
		`1. \`studio__ui_spec__spec__decisions\`（\`action: "list"\`）および \`load\` で現行仕様と登録済み決定を確認する。`,
		'2. `pi__context__tools__search` と `pi__context__tools__read`（`mode: "items"` または `"tail"`）を使って会話履歴を検索・引用し、仕様や決定台帳に反映されていない合意事項・却下理由・前提を抽出する。',
		'3. 未記録の合意・未決論点は `studio__ui_spec__spec__decisions`（`action: "propose"`）で登録する。各論点の `sourceRef` には必ず `context/entry-<entryId>` を記載すること。',
		'4. 過去の発言と現行仕様・決定済み事項の矛盾を見つけた場合は `studio__ui_spec__spec__findings`（`action: "report"`, `perspective: "consistency"`）で登録する。',
		"5. 判断が割れている重要事項は `pi__things__workspace__ask` の選択カードでユーザーへ確認する（決定の確定は人間専用）。",
	]
		.filter(Boolean)
		.join("\n");
}
