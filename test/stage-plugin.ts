// Stages the plugin into a temporary directory outside the repository root for Pi Roam integration tests.
// Works around a Chord 1.12.0 `#place(path)` precedence bug where `<repo>/node_modules/@earendil-works/pi-roam`
// inside the plugin's own root is misclassified as "outside the plugin's root" when importing `/v1/harness`.

import { cpSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));
const SKIP_MODULES = new Set(["@earendil-works", "@biomejs", "typescript", ".bin"]);
const TOP_FILES = [
	"package.json",
	"plugin.json",
	"plugin.ts",
	"messages.ts",
	"contract.ts",
	"spec-logic.ts",
	"server.ts",
	"worker.ts",
	"web.tsx",
	"README.md",
	"CHANGELOG.md",
];
const TOP_DIRS = ["shared", "ui"];

function copyTreeHardlink(src: string, dst: string): void {
	const stat = lstatSync(src);
	if (stat.isDirectory()) {
		mkdirSync(dst, { recursive: true });
		for (const entry of readdirSync(src)) {
			copyTreeHardlink(join(src, entry), join(dst, entry));
		}
		return;
	}
	if (stat.isSymbolicLink()) {
		cpSync(src, dst, { dereference: true });
		return;
	}
	try {
		linkSync(src, dst);
	} catch {
		cpSync(src, dst);
	}
}

export type StagedPlugin = {
	readonly dir: string;
	readonly cleanup: () => void;
};

let cached: StagedPlugin | undefined;

export function stagePlugin(): StagedPlugin {
	if (cached) return cached;
	const cacheBase = process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache");
	let base = cacheBase;
	try {
		mkdirSync(base, { recursive: true });
	} catch {
		base = tmpdir();
	}
	const dir = mkdtempSync(join(base, "ui-spec-studio-stage-"));
	for (const file of TOP_FILES) {
		const src = join(REPO_ROOT, file);
		if (existsSync(src)) cpSync(src, join(dir, file));
	}
	for (const folder of TOP_DIRS) {
		const src = join(REPO_ROOT, folder);
		if (existsSync(src)) cpSync(src, join(dir, folder), { recursive: true });
	}
	const srcModules = join(REPO_ROOT, "node_modules");
	const dstModules = join(dir, "node_modules");
	mkdirSync(dstModules, { recursive: true });
	for (const entry of readdirSync(srcModules)) {
		if (SKIP_MODULES.has(entry)) continue;
		copyTreeHardlink(join(srcModules, entry), join(dstModules, entry));
	}
	const cleanup = () => {
		rmSync(dir, { recursive: true, force: true });
		cached = undefined;
	};
	process.once("exit", () => {
		try {
			rmSync(dir, { recursive: true, force: true });
		} catch {
			// Best-effort cleanup on exit.
		}
	});
	cached = { dir, cleanup };
	return cached;
}
