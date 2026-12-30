// Test loader hook for Node ESM tests importing `.tsx` UI components directly for SSR (`react-dom/server`).
// Uses esbuild (installed with @earendil-works/pi-roam) only for non-node_modules `.tsx` files.

import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { sep } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

registerHooks({
	load: (url, context, next) => {
		if (!url.startsWith("file:")) return next(url, context);
		const path = fileURLToPath(url);
		if (path.split(sep).includes("node_modules")) return next(url, context);
		if (path.endsWith(".css")) {
			return { format: "module", source: "export default {};", shortCircuit: true };
		}
		if (!path.endsWith(".tsx")) return next(url, context);
		const input = readFileSync(path, "utf8");
		const result = transformSync(input, {
			loader: "tsx",
			jsx: "automatic",
			format: "esm",
			sourcefile: path,
			sourcemap: "inline",
		});
		return { format: "module", source: result.code, shortCircuit: true };
	},
});
