// The maker of this plugin's names (`studio.ui-spec.<short>`).
// Kept standalone without local imports so contract/messages/facets never form a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

/** Maker for all identifiers declared by the UI Spec Studio plugin. */
export const uiSpecPlugin = plugin("studio.ui-spec");
