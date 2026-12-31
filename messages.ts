// Localized texts for Pi Roam chrome, ticks, views, and agent tool switches.

import { uiSpecPlugin } from "./plugin.ts";

export const messages = uiSpecPlugin.messages({
	en: {
		kindTitle: "UI Spec",
		viewTitle: "UI Spec Studio",
		tickRead: "Read",
		tickPropose: "Propose changes",
		tickReview: "Review",
		tickAudit: "Request AI gap audits",
		tickEdit: "Edit and approve proposals",
		toolsTitle: "UI Spec tools",
		toolsNote:
			"Controls which UI Spec Studio tools agents receive in this place. Human editors always keep full UI access.",
		toolsHidden: "Agents in this place have no UI Spec Studio tools while disabled.",
		toolMake: "Create UI specs",
		toolLoad: "Read UI specs",
		toolValidate: "Validate YAML",
		toolRenderWireframe: "Render wireframes",
		toolRenderFlow: "Render BPMN and Mermaid flows",
		toolVersions: "Read and compare saved versions",
		toolProposalPreview: "Preview proposal diffs",
		toolBootstrap: "Draft initial 2.0 skeleton proposal",
		toolProposalCreate: "Draft source-backed change proposals",
		toolProposals: "List and inspect proposals",
		toolReview: "Record document and element reviews",
		toolCoverage: "Analyze specification coverage and domain signals",
		toolFindings: "List, report, and update gap/omission findings",
		toolDecisions: "List and propose structured specification decisions",
		toolCanvas: "Visual overview and decision comparison on Canvas boards",
		tooLarge: "The YAML specification exceeds the 500 KB limit.",
	},
});
