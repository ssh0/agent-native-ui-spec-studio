// Server facet for UI Spec Studio (`studio.ui-spec`):
// - Stores each spec's document, immutable versions, element reviews, and proposals in a Chord `thingValue`.
// - Serves `SpecToolsKind` switches via `serveToolSwitches`.
// - Never checks callers directly: Pi Roam's Things layer enforces `read`, `propose`, `review`, and human-only `edit`.

import {
	arr,
	bool,
	type Caller,
	defineFacet,
	invalid,
	nul,
	obj,
	oneOf,
	opt,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import {
	SPEC_SWITCHES,
	SpecKind,
	type SpecProposalSummary,
	SpecToolsKind,
	type SpecVersionSummary,
} from "./contract.ts";
import { uiSpecPlugin } from "./plugin.ts";
import {
	compareVersionsState,
	computeProposalPreview,
	createInitialStoredSpec,
	createProposalState,
	decideProposalState,
	EMPTY_STORED_SPEC,
	editStructuredState,
	generateListsFromState,
	loadProposalDetail,
	loadVersionDetail,
	migrateStateTo21,
	renderFlowFromState,
	renderWireframeFromState,
	reviewElementState,
	reviewSpecState,
	SpecLogicError,
	type StoredSpecState,
	saveYamlState,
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

const SpecStore = uiSpecPlugin.thingValue(SpecKind, "store", {
	version: 1,
	schema: StoredSpecSchema,
	empty: EMPTY_STORED_SPEC,
});

const SpecSwitches = uiSpecPlugin.thingValue(SpecToolsKind, "switches", switchesValue(SPEC_SWITCHES));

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

export default defineFacet((host) => {
	serveToolSwitches(host, SpecToolsKind, SPEC_SWITCHES, SpecSwitches);
	thingServer(host, SpecKind, {
		values: [SpecStore],
		making: async ({ thing, input }, ctx) => {
			if (!input.yaml) return;
			const initial = mapError(() => createInitialStoredSpec(input.yaml));
			await SpecStore.start(thing, initial, ctx);
		},
		implement: ({ thing, caller, self }) => {
			const store = SpecStore.at(self, thing);
			const actor = callerLabel(caller);
			return {
				doc: () => self.derive([store.value], ([state]) => state.doc),
				versions: () => self.derive([store.value], ([state]) => versionSummaries(state)),
				proposals: () => self.derive([store.value], ([state]) => proposalSummaries(state)),

				loadDoc: async () => store.value.value.doc,
				validateYaml: async ({ yaml }) => validateSpecSource(store.value.value, yaml),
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
						out = JSON.parse(JSON.stringify(updated.doc)) as StoredSpecState["doc"];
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
						out = JSON.parse(JSON.stringify(result.review)) as ReturnType<typeof reviewElementState>["review"];
						return result.state;
					}, ctx);
					return out!;
				},

				updateYaml: async ({ yaml, expectedUpdatedAt }, ctx) => {
					let out: StoredSpecState["doc"] | undefined;
					await store.update((current) => {
						const updated = mapError(() => saveYamlState(current, yaml, expectedUpdatedAt));
						out = JSON.parse(JSON.stringify(updated.doc)) as StoredSpecState["doc"];
						return updated;
					}, ctx);
					return out!;
				},

				editStructured: async ({ operationJson, expectedUpdatedAt }, ctx) => {
					let out: StoredSpecState["doc"] | undefined;
					await store.update((current) => {
						const updated = mapError(() => editStructuredState(current, operationJson, expectedUpdatedAt));
						out = JSON.parse(JSON.stringify(updated.doc)) as StoredSpecState["doc"];
						return updated;
					}, ctx);
					return out!;
				},

				migrateTo21: async ({ expectedUpdatedAt }, ctx) => {
					let out: StoredSpecState["doc"] | undefined;
					await store.update((current) => {
						const updated = mapError(() => migrateStateTo21(current, expectedUpdatedAt));
						out = JSON.parse(JSON.stringify(updated.doc)) as StoredSpecState["doc"];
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
