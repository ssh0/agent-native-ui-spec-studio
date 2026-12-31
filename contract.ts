// Contract for UI Spec Studio (`studio.ui-spec`):
// - `SpecKind`: a structured UI specification document with immutable versions, element reviews,
//   multi-perspective AI gap audits (findings), structured decision logs, and source-backed proposals.
// - `SpecToolsKind`: per-place agent tool switches controlling which UI Spec tools agents receive.
// Data only: imported by server, worker, web, and test facets.

import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { uiSpecPlugin } from "./plugin.ts";

export const MAX_YAML_SIZE = 500_000;

/** View token for the main UI Spec Studio screen. */
export const SpecView = uiSpecPlugin.view("spec");

export const ReviewStageSchema = oneOf("domain", "flows", "useCases", "screens", "actions");
export const ReviewStatusSchema = oneOf("draft", "approved", "changes_requested");
export const ReviewDecisionSchema = oneOf("approved", "changes_requested");
export const ElementDecisionSchema = oneOf("approved", "changes_requested", "comment");
export const ProposalStatusSchema = oneOf("proposed", "approved", "rejected");
export const FlowDiagramKindSchema = oneOf("flows", "screens", "useCases", "states");
export const ChangeKindSchema = oneOf("added", "removed", "changed");

export const AuditPerspectiveSchema = oneOf(
	"exception_edge",
	"user_journey",
	"business_ops",
	"legal_compliance",
	"consistency",
);
export const AuditFocusSchema = oneOf("all", "exception_edge", "user_journey", "business_ops", "legal_compliance");
export const FindingSeveritySchema = oneOf("blocker", "warning", "suggestion");
export const FindingStatusSchema = oneOf("open", "addressed", "dismissed");
export const DecisionStatusSchema = oneOf("open", "decided", "superseded");

export const ValidationIssueSchema = obj({
	path: str(),
	message: str(),
});

export const ReviewEntrySchema = obj({
	id: str(),
	stage: ReviewStageSchema,
	status: ReviewDecisionSchema,
	comment: str(),
	createdAt: str(),
	documentHash: str(),
	versionId: opt(str()),
});

export const SpecDocStateSchema = obj({
	yaml: str(),
	currentVersionId: union([str(), nul()]),
	reviewStatus: ReviewStatusSchema,
	reviewComment: union([str(), nul()]),
	reviewHistory: arr(ReviewEntrySchema),
	updatedAt: str(),
});

export const SpecVersionSummarySchema = obj({
	id: str(),
	documentHash: str(),
	createdAt: str(),
});

export const ElementReviewSchema = obj({
	id: str(),
	versionId: str(),
	targetKey: str(),
	targetKind: str(),
	targetTitle: str(),
	reviewer: str(),
	decision: ElementDecisionSchema,
	comment: str(),
	createdAt: str(),
});

export const CoverageGapSchema = obj({
	code: str(),
	perspective: AuditPerspectiveSchema,
	severity: FindingSeveritySchema,
	title: str(),
	detail: str(),
	missingFlowOrUseCase: str(),
	targetKeys: arr(str()),
});

export const DomainSignalSchema = obj({
	kind: oneOf("personal_data", "payment_contract", "external_integration", "multi_role_governance"),
	label: str(),
	matchedTerms: arr(str()),
	checkPrompts: arr(str()),
});

export const CoverageMetricsSchema = obj({
	flowStepsTotal: int(),
	flowStepsLinkedToUseCase: int(),
	useCasesTotal: int(),
	useCasesLinkedFromFlow: int(),
	useCasesWithExceptionBranch: int(),
	actorsTotal: int(),
	actorsInUseCases: int(),
	externalSystemsTotal: int(),
	externalSystemsInFlows: int(),
	screensTotal: int(),
	screensWithStateFlow: int(),
	deadEndScreenIds: arr(str()),
	requiredFieldsTotal: int(),
});

export const AuditLensRubricSchema = obj({
	perspective: AuditPerspectiveSchema,
	label: str(),
	subagentName: str(),
	focusPoints: arr(str()),
});

export const CoverageReportSchema = obj({
	valid: bool(),
	metrics: CoverageMetricsSchema,
	domainSignals: arr(DomainSignalSchema),
	gaps: arr(CoverageGapSchema),
	auditLenses: arr(AuditLensRubricSchema),
});

export const SpecFindingInputSchema = obj({
	perspective: AuditPerspectiveSchema,
	severity: FindingSeveritySchema,
	title: str({ min: 1, max: 300 }),
	detail: str({ min: 1, max: 4000 }),
	missingFlowOrUseCase: opt(str({ max: 2000 })),
	targetKeys: arr(str({ min: 1 }), { min: 1, max: 50 }),
});

export const SpecFindingSchema = obj({
	id: str(),
	perspective: AuditPerspectiveSchema,
	severity: FindingSeveritySchema,
	title: str(),
	detail: str(),
	missingFlowOrUseCase: str(),
	targetKeys: arr(str()),
	status: FindingStatusSchema,
	resolutionNote: opt(str()),
	linkedDecisionId: opt(str()),
	linkedProposalId: opt(str()),
	createdVersionId: union([str(), nul()]),
	createdBy: str(),
	createdAt: str(),
	updatedAt: str(),
});

export const DecisionOptionInputSchema = obj({
	id: str({ min: 1, max: 100 }),
	label: str({ min: 1, max: 300 }),
	prosCons: str({ min: 1, max: 2000 }),
});

export const DecisionOptionSchema = obj({
	id: str(),
	label: str(),
	prosCons: str(),
});

export const ProposeDecisionArgsSchema = obj({
	perspective: AuditPerspectiveSchema,
	topic: str({ min: 1, max: 300 }),
	question: str({ min: 1, max: 2000 }),
	options: arr(DecisionOptionInputSchema, { min: 2, max: 10 }),
	recommendedOptionId: union([str(), nul()]),
	targetKeys: arr(str({ min: 1 }), { min: 1, max: 50 }),
	sourceRef: opt(str({ max: 500 })),
	relatedFindingIds: opt(arr(str(), { max: 30 })),
});

export const DecideTopicArgsSchema = obj({
	decisionId: str({ min: 1 }),
	status: oneOf("decided", "superseded"),
	chosenOptionId: union([str(), nul()]),
	decisionSummary: str({ min: 1, max: 2000 }),
	rationale: str({ min: 1, max: 4000 }),
	relatedProposalId: opt(str()),
	resolveRelatedFindings: opt(bool()),
});

export const SpecDecisionSchema = obj({
	id: str(),
	perspective: AuditPerspectiveSchema,
	topic: str(),
	status: DecisionStatusSchema,
	question: str(),
	options: arr(DecisionOptionSchema),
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

export const ProposalSourceInputSchema = obj({
	kind: oneOf("chat", "attachment"),
	sourceRef: str({ min: 1, max: 500 }),
	attachmentPath: opt(str({ max: 1000 })),
	locator: str({ min: 1, max: 500 }),
	evidence: str({ min: 1, max: 3000 }),
	targetKeys: arr(str({ min: 1 }), { min: 1, max: 100 }),
});

export const ProposalSourceSchema = obj({
	kind: oneOf("chat", "attachment"),
	sourceRef: str(),
	attachmentPath: opt(str()),
	locator: str(),
	evidence: str(),
	evidenceVerified: bool(),
	targetKeys: arr(str()),
});

export const SpecProposalSummarySchema = obj({
	id: str(),
	baseVersionId: union([str(), nul()]),
	status: ProposalStatusSchema,
	summary: str(),
	createdAt: str(),
	decidedAt: union([str(), nul()]),
	decidedBy: union([str(), nul()]),
	appliedVersionId: union([str(), nul()]),
});

export const TargetChangeSummarySchema = obj({
	change: ChangeKindSchema,
	key: str(),
	kind: str(),
	id: str(),
	parentId: opt(str()),
	title: str(),
	stage: ReviewStageSchema,
});

export const ProposalDetailSchema = obj({
	id: str(),
	baseVersionId: union([str(), nul()]),
	yaml: str(),
	baseYaml: str(),
	status: ProposalStatusSchema,
	summary: str(),
	impactSummary: str(),
	sources: arr(ProposalSourceSchema),
	assumptions: arr(str()),
	questions: arr(str()),
	createdAt: str(),
	decidedAt: union([str(), nul()]),
	decidedBy: union([str(), nul()]),
	appliedVersionId: union([str(), nul()]),
	currentVersionId: union([str(), nul()]),
	stale: bool(),
	changes: arr(TargetChangeSummarySchema),
});

export const VersionDetailSchema = obj({
	id: str(),
	yaml: str(),
	documentHash: str(),
	createdAt: str(),
	current: bool(),
	feedback: arr(ElementReviewSchema),
});

export const CompareVersionsResultSchema = obj({
	fromVersionId: str(),
	toVersionId: str(),
	changes: arr(TargetChangeSummarySchema),
});

export const PreviewProposalResultSchema = obj({
	baseVersionId: union([str(), nul()]),
	changes: arr(TargetChangeSummarySchema),
});

export const CreateProposalArgsSchema = obj({
	baseVersionId: union([str(), nul()]),
	yaml: str({ min: 1, max: MAX_YAML_SIZE }),
	summary: str({ min: 1, max: 2000 }),
	impactSummary: str({ min: 1, max: 4000 }),
	sources: arr(ProposalSourceInputSchema, { min: 1, max: 30 }),
	assumptions: arr(str({ min: 1, max: 1000 }), { max: 30 }),
	questions: arr(str({ min: 1, max: 1000 }), { max: 30 }),
});

export const CreateProposalResultSchema = obj({
	id: str(),
	status: ProposalStatusSchema,
	baseVersionId: union([str(), nul()]),
	changes: arr(TargetChangeSummarySchema),
});

export const DecideProposalResultSchema = obj({
	id: str(),
	status: ProposalStatusSchema,
	appliedVersionId: union([str(), nul()]),
});

export const RenderFlowResultSchema = obj({
	format: oneOf("bpmn", "mermaid"),
	mermaid: opt(str()),
	diagrams: opt(arr(obj({ id: str(), xml: str() }))),
});

export type SpecDocState = Static<typeof SpecDocStateSchema>;
export type SpecVersionSummary = Static<typeof SpecVersionSummarySchema>;
export type SpecProposalSummary = Static<typeof SpecProposalSummarySchema>;
export type ProposalDetail = Static<typeof ProposalDetailSchema>;
export type VersionDetail = Static<typeof VersionDetailSchema>;
export type ElementReviewItem = Static<typeof ElementReviewSchema>;
export type TargetChangeSummaryItem = Static<typeof TargetChangeSummarySchema>;
export type SpecFindingItem = Static<typeof SpecFindingSchema>;
export type SpecDecisionItem = Static<typeof SpecDecisionSchema>;
export type AuditPerspective = Static<typeof AuditPerspectiveSchema>;
export type AuditFocus = Static<typeof AuditFocusSchema>;
export type FindingSeverity = Static<typeof FindingSeveritySchema>;
export type FindingStatus = Static<typeof FindingStatusSchema>;
export type DecisionStatus = Static<typeof DecisionStatusSchema>;
export type CoverageReportItem = Static<typeof CoverageReportSchema>;

export const TranscriptSearchHitSchema = obj({
	session: str(),
	conversation: str(),
	entry: int(),
	role: oneOf("assistant", "user"),
	messageAt: int(),
	snippet: str(),
	sessionTitle: str(),
});

export const SearchPastDiscussionsResultSchema = obj({
	available: bool(),
	query: str(),
	hits: arr(TranscriptSearchHitSchema),
});

export const CanvasDiagramModeSchema = oneOf("overview", "decisions");

export const SpecCanvasBoardSchema = obj({
	boardId: str(),
	workspaceId: str(),
	mode: CanvasDiagramModeSchema,
	title: str(),
	itemCount: int(),
	createdBy: str(),
	createdAt: str(),
});

export const ExportCanvasBoardResultSchema = obj({
	boardId: str(),
	title: str(),
	itemCount: int(),
});

export type TranscriptSearchHitItem = Static<typeof TranscriptSearchHitSchema>;
export type SearchPastDiscussionsResult = Static<typeof SearchPastDiscussionsResultSchema>;
export type CanvasDiagramMode = Static<typeof CanvasDiagramModeSchema>;
export type SpecCanvasBoardItem = Static<typeof SpecCanvasBoardSchema>;
export type ExportCanvasBoardResult = Static<typeof ExportCanvasBoardResultSchema>;

/** A UI Specification document Thing (`studio.ui-spec.spec`). */
export const SpecKind = uiSpecPlugin.thing("spec", {
	version: 1,
	make: { atLeast: editor },
	state: {
		doc: SpecDocStateSchema,
		versions: arr(SpecVersionSummarySchema),
		proposals: arr(SpecProposalSummarySchema),
		findings: arr(SpecFindingSchema),
		decisions: arr(SpecDecisionSchema),
		canvasBoards: arr(SpecCanvasBoardSchema),
	},
	methods: {
		/** Returns the current canonical document and review metadata. */
		loadDoc: method(obj({}), SpecDocStateSchema),
		/** Validates YAML syntax, schema, scoped IDs, and explicit references. */
		validateYaml: method(
			obj({ yaml: opt(str({ max: MAX_YAML_SIZE })) }),
			obj({ valid: bool(), issues: arr(ValidationIssueSchema) }),
		),
		/** Analyzes deterministic coverage gaps and domain/legal signals. */
		analyzeCoverage: method(obj({ yaml: opt(str({ max: MAX_YAML_SIZE })) }), CoverageReportSchema),
		/** Renders the specification as an escaped HTML wireframe fragment. */
		renderWireframe: method(
			obj({ yaml: opt(str({ max: MAX_YAML_SIZE })) }),
			obj({ format: lit("html"), html: str() }),
		),
		/** Renders business flows as BPMN 2.0 XML or screens/useCases/states as Mermaid. */
		renderFlow: method(
			obj({
				kind: opt(FlowDiagramKindSchema),
				selectedId: opt(str()),
				yaml: opt(str({ max: MAX_YAML_SIZE })),
			}),
			RenderFlowResultSchema,
		),
		/** Derives read-only screen and item/action lists from saved valid YAML. */
		generatedLists: method(obj({}), obj({ screensJson: str(), itemsJson: str(), updatedAt: str() })),
		/** Loads an immutable saved version and its version-bound element reviews. */
		loadVersion: method(obj({ versionId: str({ min: 1 }) }), VersionDetailSchema),
		/** Compares two saved versions by stable element IDs. */
		compareVersions: method(
			obj({ fromVersionId: str({ min: 1 }), toVersionId: str({ min: 1 }) }),
			CompareVersionsResultSchema,
		),
		/** Previews stable-ID changes for a candidate YAML against baseVersionId without saving. */
		previewProposal: method(
			obj({ baseVersionId: union([str(), nul()]), yaml: str({ min: 1, max: MAX_YAML_SIZE }) }),
			PreviewProposalResultSchema,
		),
		/** Loads a proposal with its diff, cited sources, assumptions, and open questions. */
		loadProposal: method(obj({ proposalId: str({ min: 1 }) }), ProposalDetailSchema),
		/** Creates an unapproved initial (baseVersionId: null, 2.0) or change proposal. */
		createProposal: method(CreateProposalArgsSchema, CreateProposalResultSchema),
		/** Records a whole-document review decision against the current valid saved YAML. */
		reviewSpec: method(
			obj({
				status: ReviewDecisionSchema,
				comment: opt(str({ max: 2000 })),
				stage: opt(ReviewStageSchema),
				expectedUpdatedAt: opt(str()),
			}),
			SpecDocStateSchema,
		),
		/** Records an element-level review decision or comment on an exact saved version. */
		reviewElement: method(
			obj({
				versionId: str({ min: 1 }),
				targetKey: str({ min: 1 }),
				decision: ElementDecisionSchema,
				comment: opt(str({ max: 2000 })),
			}),
			ElementReviewSchema,
		),
		/** Records or updates structured gap/omission findings across audit perspectives. */
		reportFindings: method(
			obj({ findings: arr(SpecFindingInputSchema, { min: 1, max: 30 }) }),
			obj({ added: arr(SpecFindingSchema) }),
		),
		/** Updates a finding's lifecycle status and optional links to a decision or proposal. */
		updateFindingStatus: method(
			obj({
				findingId: str({ min: 1 }),
				status: FindingStatusSchema,
				resolutionNote: opt(str({ max: 2000 })),
				linkedDecisionId: opt(str()),
				linkedProposalId: opt(str()),
			}),
			SpecFindingSchema,
		),
		/** Adds an open decision topic with compared options for human confirmation. */
		proposeDecision: method(ProposeDecisionArgsSchema, SpecDecisionSchema),
		/** Searches past accessible session transcripts via `pi.search` for decision mining. */
		searchPastDiscussions: method(
			obj({
				query: opt(str({ max: 300 })),
				limit: opt(int({ min: 1, max: 20 })),
			}),
			SearchPastDiscussionsResultSchema,
		),
		/** Exports an overview or decision-comparison diagram to a collaborative `pi.canvas` board. */
		exportCanvasBoard: method(
			obj({
				mode: CanvasDiagramModeSchema,
				decisionId: opt(str({ max: 200 })),
				title: opt(str({ max: 200 })),
			}),
			ExportCanvasBoardResultSchema,
		),
		/** Human-only: starts a multi-perspective AI gap audit in the current session. */
		requestAudit: method(
			obj({
				focus: AuditFocusSchema,
				stage: opt(ReviewStageSchema),
				note: opt(str({ max: 2000 })),
			}),
			obj({ sent: bool(), sessionId: str() }),
		),
		/** Human-only: asks the session agent to mine past conversation history for unrecorded decisions. */
		requestContextMining: method(
			obj({
				query: opt(str({ max: 300 })),
				note: opt(str({ max: 1000 })),
			}),
			obj({ sent: bool(), sessionId: str() }),
		),
		/** Human-only: finalizes or supersedes a decision topic and optionally resolves linked findings. */
		decideTopic: method(DecideTopicArgsSchema, SpecDecisionSchema),
		/** Human-only: saves canonical YAML (drafts allowed; relation errors rejected). */
		updateYaml: method(
			obj({
				yaml: str({ min: 1, max: MAX_YAML_SIZE }),
				expectedUpdatedAt: opt(str()),
			}),
			SpecDocStateSchema,
		),
		/** Human-only: applies a structured EditOperation JSON against saved valid YAML. */
		editStructured: method(
			obj({
				operationJson: str({ min: 1, max: MAX_YAML_SIZE }),
				expectedUpdatedAt: opt(str()),
			}),
			SpecDocStateSchema,
		),
		/** Human-only: explicitly migrates saved valid 2.0 YAML to 2.1. */
		migrateTo21: method(obj({ expectedUpdatedAt: str() }), SpecDocStateSchema),
		/** Human-only: approves (applies as new version) or rejects a pending proposal. */
		decideProposal: method(
			obj({ proposalId: str({ min: 1 }), decision: oneOf("approved", "rejected") }),
			DecideProposalResultSchema,
		),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: [
				"doc",
				"versions",
				"proposals",
				"findings",
				"decisions",
				"canvasBoards",
				"loadDoc",
				"validateYaml",
				"analyzeCoverage",
				"searchPastDiscussions",
				"renderWireframe",
				"renderFlow",
				"generatedLists",
				"loadVersion",
				"compareVersions",
				"previewProposal",
				"loadProposal",
			],
			atLeast: viewer,
		},
		propose: {
			label: messages.message("tickPropose"),
			gives: ["read", "createProposal", "proposeDecision", "exportCanvasBoard"],
			atLeast: participant,
		},
		review: {
			label: messages.message("tickReview"),
			gives: ["read", "reviewSpec", "reviewElement", "reportFindings", "updateFindingStatus"],
			atLeast: participant,
		},
		audit: {
			label: messages.message("tickAudit"),
			for: "people",
			gives: ["read", "requestAudit", "requestContextMining"],
			atLeast: participant,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: [
				"read",
				"propose",
				"review",
				"audit",
				"updateYaml",
				"editStructured",
				"migrateTo21",
				"decideProposal",
				"decideTopic",
			],
			atLeast: editor,
		},
	},
	input: obj({ yaml: opt(str({ max: MAX_YAML_SIZE })) }),
});

/** ID of a UI Spec Thing. */
export type SpecId = IdOf<typeof SpecKind>;
export const SpecId = str<SpecId>();

/** Original v1 switch list kept for store migration tests. */
export const SPEC_SWITCHES_V1 = [
	"make",
	"load",
	"validate",
	"render_wireframe",
	"render_flow",
	"versions",
	"proposal_preview",
	"bootstrap",
	"proposal_create",
	"proposals",
	"review",
] as const;

/** Original v2 switch list kept for store migration tests. */
export const SPEC_SWITCHES_V2 = [
	"make",
	"load",
	"validate",
	"coverage",
	"render_wireframe",
	"render_flow",
	"versions",
	"proposal_preview",
	"bootstrap",
	"proposal_create",
	"proposals",
	"review",
	"findings",
	"decisions",
] as const;

/** Original v3 switch list kept for store migration tests. */
export const SPEC_SWITCHES_V3 = [
	"make",
	"load",
	"validate",
	"coverage",
	"render_wireframe",
	"render_flow",
	"versions",
	"proposal_preview",
	"bootstrap",
	"proposal_create",
	"proposals",
	"review",
	"findings",
	"decisions",
	"drift",
	"canvas",
] as const;

/** Agent tool switches exposed per Place for UI Spec Studio (v4 keeps specification-only canvas tool). */
export const SPEC_SWITCHES = [
	"make",
	"load",
	"validate",
	"coverage",
	"render_wireframe",
	"render_flow",
	"versions",
	"proposal_preview",
	"bootstrap",
	"proposal_create",
	"proposals",
	"review",
	"findings",
	"decisions",
	"canvas",
] as const;

/** Per-place switch set controlling which UI Spec tools agents receive. */
export const SpecToolsKind = uiSpecPlugin.thing("tools", toolSwitches(SPEC_SWITCHES, "UI Spec tools"));

export type SpecToolsId = IdOf<typeof SpecToolsKind>;
