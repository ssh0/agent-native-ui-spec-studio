// View-local address piece for the UI Spec Studio thing view.
// Empty segments -> editor; `~proposals[/<id>]` -> proposals tab; `~reviews[/<id>]` -> version review tab.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

export type SpecTab = "editor" | "proposals" | "reviews";

export type SpecRouteState = {
	readonly tab: SpecTab;
	readonly itemId?: string;
};

export const EDITOR_ROUTE: SpecRouteState = { tab: "editor" };

export const SpecRoute: RouteShape<SpecRouteState> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: EDITOR_ROUTE, inner: [] };
		if (segments[0] === "~proposals") {
			if (segments.length === 1) return { value: { tab: "proposals" }, inner: [] };
			if (segments.length === 2 && segments[1]) {
				return { value: { tab: "proposals", itemId: segments[1] }, inner: [] };
			}
			return undefined;
		}
		if (segments[0] === "~reviews") {
			if (segments.length === 1) return { value: { tab: "reviews" }, inner: [] };
			if (segments.length === 2 && segments[1]) {
				return { value: { tab: "reviews", itemId: segments[1] }, inner: [] };
			}
			return undefined;
		}
		return undefined;
	},
	format: (state) => {
		if (state.tab === "proposals") {
			return state.itemId ? ["~proposals", state.itemId] : ["~proposals"];
		}
		if (state.tab === "reviews") {
			return state.itemId ? ["~reviews", state.itemId] : ["~reviews"];
		}
		return [];
	},
};
