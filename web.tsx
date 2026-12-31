// Web facet for UI Spec Studio (`studio.ui-spec`):
// - Registers the `SpecKind` view (`SpecStudioScreen`) with its own route piece (`SpecRoute`).
// - Registers `SpecToolsKind` switches inside Place Settings under Agent tools.
// - Registers `@`-mention support for `SpecKind` Things and plugin translations.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, DescriptionIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { SPEC_SWITCHES, SpecKind, SpecToolsKind, SpecView } from "./contract.ts";
import { messages } from "./messages.ts";
import { SpecRoute } from "./ui/spec-route.ts";
import { SPEC_VIEW_READ, SpecStudioScreen } from "./ui/spec-studio-view.tsx";
import "./ui/spec-studio.css";

export default defineFacet((_host, self) => {
	thingPage(self, SpecKind, {
		title: messages.message("kindTitle"),
		icon: DescriptionIcon,
		views: [
			{
				id: SpecView,
				title: messages.message("viewTitle"),
				area: "main",
				component: SpecStudioScreen,
				route: SpecRoute,
				read: SPEC_VIEW_READ,
				keepMounted: true,
			},
		],
	});
	switchesPage(self, SpecToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: DescriptionIcon,
		switches: SPEC_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			make: { label: messages.message("toolMake") },
			load: { label: messages.message("toolLoad") },
			validate: { label: messages.message("toolValidate") },
			coverage: { label: messages.message("toolCoverage") },
			render_wireframe: { label: messages.message("toolRenderWireframe") },
			render_flow: { label: messages.message("toolRenderFlow") },
			versions: { label: messages.message("toolVersions") },
			proposal_preview: { label: messages.message("toolProposalPreview") },
			bootstrap: { label: messages.message("toolBootstrap") },
			proposal_create: { label: messages.message("toolProposalCreate") },
			proposals: { label: messages.message("toolProposals") },
			review: { label: messages.message("toolReview") },
			findings: { label: messages.message("toolFindings") },
			decisions: { label: messages.message("toolDecisions") },
			canvas: { label: messages.message("toolCanvas") },
		},
	});
	thingMention(self, SpecKind, { title: messages.message("kindTitle"), icon: DescriptionIcon });
	self.contribute(Translations, messages.translations);
});
