// Worker facet for UI Spec Studio (`studio.ui-spec`):
// - Exposes switchable agent tools via `switchedTools` + `switchesTools` (`SpecToolsKind`).
// - Agents can read, validate, analyze coverage, render, inspect versions, report findings,
//   propose decisions, preview/draft proposals, and review.
// - Canonical edits, proposal approvals, audit triggers, and final decisions are human-only (`for: "people"`).
// - Registers `@`-mention expansion including active decided topics and open finding counts.

import {
	agentKind,
	agentTool,
	arr,
	bool,
	type Ctx,
	contribute,
	defineFacet,
	nul,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	str,
	union,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	switchedTools,
	switchesTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type Budget, thingMention } from "@earendil-works/pi-roam/v1/worker/mentions";
import {
	AuditPerspectiveSchema,
	CanvasDiagramModeSchema,
	CompareVersionsResultSchema,
	CoverageReportSchema,
	CreateProposalResultSchema,
	DecisionOptionInputSchema,
	DecisionStatusSchema,
	ElementDecisionSchema,
	ElementReviewSchema,
	ExportCanvasBoardResultSchema,
	FindingStatusSchema,
	FlowDiagramKindSchema,
	MAX_YAML_SIZE,
	PreviewProposalResultSchema,
	ProposalDetailSchema,
	ProposalSourceInputSchema,
	RenderFlowResultSchema,
	ReviewDecisionSchema,
	ReviewStageSchema,
	SPEC_SWITCHES,
	SpecCanvasBoardSchema,
	SpecDecisionSchema,
	SpecDocStateSchema,
	SpecFindingInputSchema,
	SpecFindingSchema,
	SpecId,
	SpecKind,
	SpecProposalSummarySchema,
	SpecToolsKind,
	SpecVersionSummarySchema,
	ValidationIssueSchema,
	VersionDetailSchema,
} from "./contract.ts";
import { uiSpecPlugin } from "./plugin.ts";

const OPEN = agentTool(Workspace.name, "open");
const SPEC_FROM = `\`spec\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

const SPEC_NAMESPACE = {
	name: agentKind(SpecKind.name),
	description:
		"UI Spec Studio: structured YAML 2.0/2.1 UI specs, coverage/gap audits, findings, decision logs, diagrams, and AI proposals.",
};

// Kept under code mode's 400-character namespace instruction limit.
const SPEC_INSTRUCTIONS =
	"Use make+open. Audit via coverage, findings, decisions, and canvas (visual overview/compare); ask people with pi__things__workspace__ask. Draft 2.0 with proposal_preview+bootstrap; changes with proposal_preview+proposal_create. Canonical edits, approvals, and final decisions are human-only.";

const ENCODER = new TextEncoder();

export default defineFacet((host, self) => {
	contribute(host, uiSpecPlugin.id("tools"), (part) => {
		const session = part.registry(WorkerRuntime).value.session;
		switchedTools(part, SpecToolsKind, buildTools(session), SPEC_NAMESPACE);
	});
	switchesTools(self, SpecToolsKind, {
		description: SPEC_NAMESPACE.description,
		instructions: SPEC_INSTRUCTIONS,
		names: SPEC_SWITCHES,
		seed: "UI Spec tools",
	});
	thingMention(self, SpecKind, { expand: expandSpecMention });
});

async function expandSpecMention(spec: Reference<typeof SpecKind.contract>, budget: Budget, ctx: Ctx<PiRoamPrincipal>) {
	const read = withTicks(spec, "read");
	if (read === undefined) return { kind: "unavailable" } as const;
	const doc = await read.loadDoc({}, ctx);
	const proposals = read.proposals.value;
	const findings = read.findings.value;
	const decisions = read.decisions.value;
	const pending = proposals.filter((p) => p.status === "proposed").length;
	const openFindings = findings.filter((f) => f.status === "open");
	const blockerCount = openFindings.filter((f) => f.severity === "blocker").length;
	const openDecisions = decisions.filter((d) => d.status === "open").length;
	const decided = decisions.filter((d) => d.status === "decided").slice(0, 10);

	const headParts = [
		`UI Spec (review: ${doc.reviewStatus}, version: ${doc.currentVersionId ?? "none"}, pending proposals: ${pending}, open findings: ${openFindings.length} (blockers: ${blockerCount}), open decisions: ${openDecisions}, decided: ${decisions.filter((d) => d.status === "decided").length})`,
	];
	if (decided.length > 0) {
		headParts.push("Active decisions:");
		for (const item of decided) {
			headParts.push(`- [決定済み] ${item.topic}: ${item.decisionSummary}`);
		}
	}
	const head = headParts.join("\n");

	if (!doc.yaml) {
		return { kind: "expanded", content: [{ type: "text" as const, text: `${head}\n(empty)` }] } as const;
	}
	const lines = doc.yaml.split("\n");
	const kept: string[] = [];
	let bytes = ENCODER.encode(head).length;
	const usedLines = headParts.length;
	for (const line of lines) {
		bytes += ENCODER.encode(line).length + 1;
		if (bytes > budget.bytes || usedLines + kept.length >= budget.lines - 1) break;
		kept.push(line);
	}
	const content = [{ type: "text" as const, text: `${head}\n${kept.join("\n")}` }];
	if (kept.length === lines.length) return { kind: "expanded", content } as const;
	const cut = `${lines.length - kept.length} more lines; ${agentTool(SpecKind.name, "load")} reads the full spec`;
	return { kind: "expanded", content, cut } as const;
}

function buildTools(session: SessionId) {
	return [
		makeTool(session),
		loadTool(),
		validateTool(),
		coverageTool(),
		renderWireframeTool(),
		renderFlowTool(),
		versionsTool(),
		proposalPreviewTool(),
		bootstrapTool(),
		proposalCreateTool(),
		proposalsTool(),
		reviewTool(),
		findingsTool(),
		decisionsTool(),
		canvasTool(),
	];
}

function makeTool(session: SessionId) {
	return defineTool({
		name: agentTool(SpecKind.name, "make"),
		description:
			`Creates an empty UI Spec Thing in your session, or in a place (${WORKSPACE_FROM}). ` +
			`Answers \`{ spec }\`. Next, call ${OPEN}({ thing: spec }) so the person can view it. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			name: str({ min: 1, max: 200 }),
		}),
		structuredOutputSchema: obj({ spec: SpecId }),
		execute: async ({ workspace, name }, _api, context) => {
			const spec = await chord(async (ctx) => {
				const here = await ctx.get(Workspace, { workspace: session });
				return makeAsAgents(here, workspace, SpecKind, { name, input: {} }, ctx);
			}, context);
			return answered({ spec });
		},
	});
}

function loadTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "load"),
		description: `Loads a UI Spec's canonical YAML, review metadata, versions, and proposal summaries (${SPEC_FROM}).`,
		parameters: obj({ spec: SpecId }),
		structuredOutputSchema: obj({
			doc: SpecDocStateSchema,
			versions: arr(SpecVersionSummarySchema),
			proposals: arr(SpecProposalSummarySchema),
		}),
		replay: "safe",
		execute: async ({ spec }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const ref = await getThingWith(SpecKind, spec, "read", ctx);
					const doc = await ref.loadDoc({}, ctx);
					return { doc, versions: ref.versions.value, proposals: ref.proposals.value };
				}, context),
			),
	});
}

function validateTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "validate"),
		description: `Validates UI specification YAML (or saved YAML when omitted) across schema, IDs, and references (${SPEC_FROM}).`,
		parameters: obj({ spec: SpecId, yaml: opt(str({ max: MAX_YAML_SIZE })) }),
		structuredOutputSchema: obj({ valid: bool(), issues: arr(ValidationIssueSchema) }),
		replay: "safe",
		execute: async ({ spec, yaml }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(SpecKind, spec, "read", ctx)).validateYaml({ yaml }, ctx),
					context,
				),
			),
	});
}

function coverageTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "coverage"),
		description: `Runs deterministic gap analysis (exception branches, user lifecycle, dead-end screens, ops handoffs, legal/domain signals) and returns 4 audit lens rubrics (${SPEC_FROM}).`,
		parameters: obj({ spec: SpecId, yaml: opt(str({ max: MAX_YAML_SIZE })) }),
		structuredOutputSchema: CoverageReportSchema,
		replay: "safe",
		execute: async ({ spec, yaml }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(SpecKind, spec, "read", ctx)).analyzeCoverage({ yaml }, ctx),
					context,
				),
			),
	});
}

function renderWireframeTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "render_wireframe"),
		description: `Renders a UI Spec as an escaped HTML wireframe fragment (${SPEC_FROM}).`,
		parameters: obj({ spec: SpecId, yaml: opt(str({ max: MAX_YAML_SIZE })) }),
		structuredOutputSchema: obj({ format: str(), html: str() }),
		replay: "safe",
		execute: async ({ spec, yaml }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(SpecKind, spec, "read", ctx)).renderWireframe({ yaml }, ctx),
					context,
				),
			),
	});
}

function renderFlowTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "render_flow"),
		description: `Renders business flows as BPMN 2.0 XML, or screens/useCases/states as Mermaid (${SPEC_FROM}).`,
		parameters: obj({
			spec: SpecId,
			kind: opt(FlowDiagramKindSchema),
			selectedId: opt(str()),
			yaml: opt(str({ max: MAX_YAML_SIZE })),
		}),
		structuredOutputSchema: RenderFlowResultSchema,
		replay: "safe",
		execute: async ({ spec, kind, selectedId, yaml }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await getThingWith(SpecKind, spec, "read", ctx)).renderFlow({ kind, selectedId, yaml }, ctx),
					context,
				),
			),
	});
}

function versionsTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "versions"),
		description: `Lists saved versions, loads one (\`versionId\`), or compares two (\`fromVersionId\` & \`toVersionId\`) (${SPEC_FROM}).`,
		parameters: obj({
			spec: SpecId,
			action: oneOf("list", "load", "compare"),
			versionId: opt(str()),
			fromVersionId: opt(str()),
			toVersionId: opt(str()),
		}),
		structuredOutputSchema: union([
			obj({ currentVersionId: union([str(), nul()]), versions: arr(SpecVersionSummarySchema) }),
			VersionDetailSchema,
			CompareVersionsResultSchema,
		]),
		replay: "safe",
		execute: async ({ spec, action, versionId, fromVersionId, toVersionId }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const ref = await getThingWith(SpecKind, spec, "read", ctx);
					if (action === "load" && versionId) return ref.loadVersion({ versionId }, ctx);
					if (action === "compare" && fromVersionId && toVersionId) {
						return ref.compareVersions({ fromVersionId, toVersionId }, ctx);
					}
					const doc = await ref.loadDoc({}, ctx);
					return { currentVersionId: doc.currentVersionId, versions: ref.versions.value };
				}, context),
			),
	});
}

function proposalPreviewTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "proposal_preview"),
		description: `Previews stable-ID changes for candidate YAML against \`baseVersionId\` (null for initial 2.0 skeleton) without saving (${SPEC_FROM}). Use returned keys to map proposal sources.`,
		parameters: obj({
			spec: SpecId,
			baseVersionId: union([str(), nul()]),
			yaml: str({ min: 1, max: MAX_YAML_SIZE }),
		}),
		structuredOutputSchema: PreviewProposalResultSchema,
		replay: "safe",
		execute: async ({ spec, baseVersionId, yaml }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await getThingWith(SpecKind, spec, "read", ctx)).previewProposal({ baseVersionId, yaml }, ctx),
					context,
				),
			),
	});
}

function bootstrapTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "bootstrap"),
		description: `Drafts the initial unapproved version 2.0 skeleton proposal when the spec is empty (${SPEC_FROM}). Cite real sources mapping every target key from proposal_preview. Canonical YAML stays empty until a human approves it.`,
		parameters: obj({
			spec: SpecId,
			yaml: str({ min: 1, max: MAX_YAML_SIZE }),
			summary: str({ min: 1, max: 2000 }),
			impactSummary: str({ min: 1, max: 4000 }),
			sources: arr(ProposalSourceInputSchema, { min: 1, max: 30 }),
			assumptions: arr(str({ min: 1, max: 1000 }), { max: 30 }),
			questions: arr(str({ min: 1, max: 1000 }), { max: 30 }),
		}),
		structuredOutputSchema: CreateProposalResultSchema,
		execute: async ({ spec, ...args }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await getThingWith(SpecKind, spec, "propose", ctx)).createProposal(
							{ ...args, baseVersionId: null },
							ctx,
						),
					context,
				),
			),
	});
}

function proposalCreateTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "proposal_create"),
		description: `Drafts a source-backed UI specification change proposal against \`baseVersionId\` (${SPEC_FROM}). Does not modify canonical YAML until a human editor approves it.`,
		parameters: obj({
			spec: SpecId,
			baseVersionId: str({ min: 1 }),
			yaml: str({ min: 1, max: MAX_YAML_SIZE }),
			summary: str({ min: 1, max: 2000 }),
			impactSummary: str({ min: 1, max: 4000 }),
			sources: arr(ProposalSourceInputSchema, { min: 1, max: 30 }),
			assumptions: arr(str({ min: 1, max: 1000 }), { max: 30 }),
			questions: arr(str({ min: 1, max: 1000 }), { max: 30 }),
		}),
		structuredOutputSchema: CreateProposalResultSchema,
		execute: async ({ spec, ...args }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(SpecKind, spec, "propose", ctx)).createProposal(args, ctx),
					context,
				),
			),
	});
}

function proposalsTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "proposals"),
		description: `Lists proposal summaries, or loads a specific proposal's diff, sources, assumptions, and questions when \`proposalId\` is provided (${SPEC_FROM}).`,
		parameters: obj({
			spec: SpecId,
			proposalId: opt(str()),
		}),
		structuredOutputSchema: union([obj({ proposals: arr(SpecProposalSummarySchema) }), ProposalDetailSchema]),
		replay: "safe",
		execute: async ({ spec, proposalId }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const ref = await getThingWith(SpecKind, spec, "read", ctx);
					if (proposalId) return ref.loadProposal({ proposalId }, ctx);
					return { proposals: ref.proposals.value };
				}, context),
			),
	});
}

function reviewTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "review"),
		description: `Records a whole-document review (\`kind: "document"\`) or version-bound element review (\`kind: "element"\`) (${SPEC_FROM}).`,
		parameters: obj({
			spec: SpecId,
			kind: oneOf("document", "element"),
			status: opt(ReviewDecisionSchema),
			stage: opt(ReviewStageSchema),
			expectedUpdatedAt: opt(str()),
			versionId: opt(str()),
			targetKey: opt(str()),
			decision: opt(ElementDecisionSchema),
			comment: opt(str({ max: 2000 })),
		}),
		structuredOutputSchema: union([SpecDocStateSchema, ElementReviewSchema]),
		execute: async (args, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const ref = await getThingWith(SpecKind, args.spec, "review", ctx);
					if (args.kind === "element") {
						return ref.reviewElement(
							{
								versionId: args.versionId ?? "",
								targetKey: args.targetKey ?? "",
								decision: args.decision ?? "comment",
								comment: args.comment,
							},
							ctx,
						);
					}
					return ref.reviewSpec(
						{
							status: args.status ?? "changes_requested",
							comment: args.comment,
							stage: args.stage,
							expectedUpdatedAt: args.expectedUpdatedAt,
						},
						ctx,
					);
				}, context),
			),
	});
}

function findingsTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "findings"),
		description: `Lists (\`action: "list"\`), reports (\`"report"\`), or updates status (\`"resolve"\`, \`"dismiss"\`, \`"reopen"\`) of multi-perspective gap findings (${SPEC_FROM}). Use targetKeys: ["spec:root"] for missing whole flows or use cases.`,
		parameters: obj({
			spec: SpecId,
			action: oneOf("list", "report", "resolve", "dismiss", "reopen"),
			status: opt(FindingStatusSchema),
			perspective: opt(AuditPerspectiveSchema),
			findings: opt(arr(SpecFindingInputSchema, { min: 1, max: 30 })),
			findingId: opt(str()),
			resolutionNote: opt(str({ max: 2000 })),
			linkedDecisionId: opt(str()),
			linkedProposalId: opt(str()),
		}),
		structuredOutputSchema: union([
			obj({ findings: arr(SpecFindingSchema) }),
			obj({ added: arr(SpecFindingSchema) }),
			SpecFindingSchema,
		]),
		execute: async (args, _api, context) =>
			answered(
				await chord(async (ctx) => {
					if (args.action === "list") {
						const ref = await getThingWith(SpecKind, args.spec, "read", ctx);
						const list = ref.findings.value.filter(
							(item) =>
								(!args.status || item.status === args.status) &&
								(!args.perspective || item.perspective === args.perspective),
						);
						return { findings: list };
					}
					const ref = await getThingWith(SpecKind, args.spec, "review", ctx);
					if (args.action === "report") {
						return ref.reportFindings({ findings: args.findings ?? [] }, ctx);
					}
					const nextStatus =
						args.action === "resolve" ? "addressed" : args.action === "dismiss" ? "dismissed" : "open";
					return ref.updateFindingStatus(
						{
							findingId: args.findingId ?? "",
							status: nextStatus,
							resolutionNote: args.resolutionNote,
							linkedDecisionId: args.linkedDecisionId,
							linkedProposalId: args.linkedProposalId,
						},
						ctx,
					);
				}, context),
			),
	});
}

function decisionsTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "decisions"),
		description: `Lists (\`action: "list"\`) or proposes an open decision topic with 2+ options (\`action: "propose"\`) in the Decision Log (${SPEC_FROM}). Finalizing decisions is human-only; ask people with pi__things__workspace__ask.`,
		parameters: obj({
			spec: SpecId,
			action: oneOf("list", "propose"),
			status: opt(DecisionStatusSchema),
			perspective: opt(AuditPerspectiveSchema),
			topic: opt(str({ min: 1, max: 300 })),
			question: opt(str({ min: 1, max: 2000 })),
			options: opt(arr(DecisionOptionInputSchema, { min: 2, max: 10 })),
			recommendedOptionId: opt(union([str(), nul()])),
			targetKeys: opt(arr(str({ min: 1 }), { min: 1, max: 50 })),
			sourceRef: opt(str({ max: 500 })),
			relatedFindingIds: opt(arr(str(), { max: 30 })),
		}),
		structuredOutputSchema: union([obj({ decisions: arr(SpecDecisionSchema) }), SpecDecisionSchema]),
		execute: async (args, _api, context) =>
			answered(
				await chord(async (ctx) => {
					if (args.action === "list") {
						const ref = await getThingWith(SpecKind, args.spec, "read", ctx);
						const list = ref.decisions.value.filter((item) => !args.status || item.status === args.status);
						return { decisions: list };
					}
					const ref = await getThingWith(SpecKind, args.spec, "propose", ctx);
					return ref.proposeDecision(
						{
							perspective: args.perspective ?? "business_ops",
							topic: args.topic ?? "",
							question: args.question ?? "",
							options: args.options ?? [],
							recommendedOptionId: args.recommendedOptionId ?? null,
							targetKeys: args.targetKeys ?? ["spec:root"],
							sourceRef: args.sourceRef,
							relatedFindingIds: args.relatedFindingIds,
						},
						ctx,
					);
				}, context),
			),
	});
}

function canvasTool() {
	return defineTool({
		name: agentTool(SpecKind.name, "canvas"),
		description: `Lists exported Canvas boards (\`action: "list"\`) or creates a collaborative \`pi.canvas\` board (\`action: "export"\`, \`mode: "overview" | "decisions"\`) for visual review and option comparison (${SPEC_FROM}).`,
		parameters: obj({
			spec: SpecId,
			action: oneOf("list", "export"),
			mode: opt(CanvasDiagramModeSchema),
			decisionId: opt(str({ max: 200 })),
			title: opt(str({ max: 200 })),
		}),
		structuredOutputSchema: union([obj({ canvasBoards: arr(SpecCanvasBoardSchema) }), ExportCanvasBoardResultSchema]),
		execute: async (args, _api, context) =>
			answered(
				await chord(async (ctx) => {
					if (args.action === "list") {
						const ref = await getThingWith(SpecKind, args.spec, "read", ctx);
						return { canvasBoards: ref.canvasBoards.value };
					}
					const ref = await getThingWith(SpecKind, args.spec, "propose", ctx);
					return ref.exportCanvasBoard(
						{
							mode: args.mode ?? "overview",
							decisionId: args.decisionId,
							title: args.title,
						},
						ctx,
					);
				}, context),
			),
	});
}
