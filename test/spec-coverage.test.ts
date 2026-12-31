// Unit tests for deterministic multi-perspective coverage & domain-signal analysis.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SPEC_YAML } from "../shared/default-spec.ts";
import { analyzeSpecCoverage, suggestContextQueries } from "../shared/spec-coverage.ts";
import { parseSpecYaml } from "../shared/spec-utils.ts";

describe("analyzeSpecCoverage", () => {
	it("produces metrics and 4 structured audit lenses for the default spec", () => {
		const parsed = parseSpecYaml(DEFAULT_SPEC_YAML);
		assert.ok(parsed.spec);
		const report = analyzeSpecCoverage(parsed.spec!);
		assert.equal(report.valid, true);
		assert.equal(report.auditLenses.length, 4);
		assert.deepEqual(
			report.auditLenses.map((l) => l.perspective),
			["exception_edge", "user_journey", "business_ops", "legal_compliance"],
		);
		assert.equal(report.metrics.useCasesTotal, parsed.spec!.useCases.length);
		assert.equal(report.metrics.screensTotal, parsed.spec!.screens.length);
		assert.ok(report.domainSignals.some((s) => s.kind === "multi_role_governance"));
	});

	it("flags missing exception branches, unlinked flow steps, unused actors, dead-end screens, and missing state flows", () => {
		const parsed = parseSpecYaml(DEFAULT_SPEC_YAML);
		assert.ok(parsed.spec);
		const spec = structuredClone(parsed.spec!);
		// Remove exception branch from UC
		spec.useCases[0]!.branches = spec.useCases[0]!.branches.filter((b) => b.kind !== "exception");
		// Unlink first flow step from UC
		const firstStep = spec.flows[0]!.steps.find((s) => !("kind" in s) || s.kind === "step");
		if (firstStep && "useCase" in firstStep) delete firstStep.useCase;
		// Add an unused actor and an unused external system
		spec.domain.actors.push({ id: "auditor", title: "監査担当", description: "監査を行う" });
		spec.domain.externalSystems.push({ id: "billing", title: "決済サービス", description: "課金・請求を行う" });
		// Clear screen stateFlow and outgoing transitions for a dead-end screen
		const targetScreen = spec.screens[1]!;
		targetScreen.stateFlow = { initial: null, states: [], transitions: [] };
		spec.transitions = spec.transitions.filter((t) => t.from !== targetScreen.id);

		const report = analyzeSpecCoverage(spec);
		const codes = new Set(report.gaps.map((g) => g.code));

		assert.ok(codes.has("UC_NO_EXCEPTION_BRANCH"));
		assert.ok(codes.has("FLOW_STEP_NO_USE_CASE"));
		assert.ok(codes.has("ACTOR_NO_USE_CASE"));
		assert.ok(codes.has("EXTERNAL_SYSTEM_UNUSED"));
		assert.ok(codes.has("SCREEN_NO_STATE_FLOW"));
		assert.ok(codes.has("SCREEN_DEAD_END"));
		assert.ok(report.metrics.deadEndScreenIds.includes(targetScreen.id));
	});

	it("detects personal data and payment/contract legal compliance signals and gaps", () => {
		const parsed = parseSpecYaml(DEFAULT_SPEC_YAML);
		assert.ok(parsed.spec);
		const spec = structuredClone(parsed.spec!);
		spec.domain.entities[0]!.fields.push(
			{ id: "email", title: "メールアドレス", type: "string", required: true },
			{ id: "price", title: "決済金額", type: "number", required: true },
		);

		const report = analyzeSpecCoverage(spec);
		const signalKinds = new Set(report.domainSignals.map((s) => s.kind));
		const codes = new Set(report.gaps.map((g) => g.code));

		assert.ok(signalKinds.has("personal_data"));
		assert.ok(signalKinds.has("payment_contract"));
		assert.ok(codes.has("LEGAL_PERSONAL_DATA_LIFECYCLE"));
		assert.ok(codes.has("LEGAL_COMMERCIAL_TRANSACTION"));
		assert.ok(report.metrics.requiredFieldsTotal >= 2);
	});

	it("suggests deduplicated search queries prioritizing open decisions and findings", () => {
		const parsed = parseSpecYaml(DEFAULT_SPEC_YAML);
		assert.ok(parsed.spec);
		const queries = suggestContextQueries(
			parsed.spec!,
			[
				{ topic: "権限境界の定義", status: "open" },
				{ topic: "決定済みトピック", status: "decided" },
			],
			[{ title: "通信エラー時の入力保持", status: "open" }],
		);
		assert.equal(queries[0], "権限境界の定義");
		assert.equal(queries[1], "通信エラー時の入力保持");
		assert.ok(!queries.includes("決定済みトピック"));
		assert.ok(queries.length <= 6);
	});
});
