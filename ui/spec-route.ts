// View-local address piece for the UI Spec Studio thing view.
// Empty -> editor; `~audit[/<id>]` -> gap audit & decision log; `~proposals[/<id>]` -> proposals; `~reviews[/<id>]` -> reviews.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

export type SpecTab = "editor" | "audit" | "proposals" | "reviews";

export type SpecRouteState = {
	readonly tab: SpecTab;
	readonly itemId?: string;
};

export const EDITOR_ROUTE: SpecRouteState = { tab: "editor" };

export const SpecRoute: RouteShape<SpecRouteState> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: EDITOR_ROUTE, inner: [] };
		const mapping: Record<string, SpecTab> = {
			"~audit": "audit",
			"~proposals": "proposals",
			"~reviews": "reviews",
		};
		const tab = mapping[segments[0] ?? ""];
		if (!tab) return undefined;
		if (segments.length === 1) return { value: { tab }, inner: [] };
		if (segments.length === 2 && segments[1]) {
			return { value: { tab, itemId: segments[1] }, inner: [] };
		}
		return undefined;
	},
	format: (state) => {
		if (state.tab === "audit") {
			return state.itemId ? ["~audit", state.itemId] : ["~audit"];
		}
		if (state.tab === "proposals") {
			return state.itemId ? ["~proposals", state.itemId] : ["~proposals"];
		}
		if (state.tab === "reviews") {
			return state.itemId ? ["~reviews", state.itemId] : ["~reviews"];
		}
		return [];
	},
};
