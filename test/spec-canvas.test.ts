import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ItemId } from "@earendil-works/pi-roam/v1/canvas";
import { DEFAULT_SPEC_YAML } from "../shared/default-spec.ts";
import { buildSpecCanvasItems } from "../shared/spec-canvas.ts";
import { parseSpecYaml } from "../shared/spec-utils.ts";

function makeDeterministicId() {
	let n = 0;
	return () => `item-${++n}` as ItemId;
}

function assertValidCanvasItems(items: ReturnType<typeof buildSpecCanvasItems>["items"]) {
	assert.ok(items.length > 0 && items.length <= 500, `Unexpected item count: ${items.length}`);
	for (const item of items) {
		assert.ok(item.w > 0, `Item ${item.id} must have w > 0`);
		assert.ok(item.h > 0, `Item ${item.id} must have h > 0`);
		if (item.body.kind === "line") {
			assert.ok(item.body.x1 >= 0 && item.body.x1 <= 1);
			assert.ok(item.body.y1 >= 0 && item.body.y1 <= 1);
			assert.ok(item.body.x2 >= 0 && item.body.x2 <= 1);
			assert.ok(item.body.y2 >= 0 && item.body.y2 <= 1);
		}
		if (item.body.kind === "text") {
			assert.ok(item.body.text.length > 0 && item.body.text.length <= 2000);
		}
	}
}

describe("spec-canvas layout generator", () => {
	it("builds a valid overview map with screens, transitions, findings, and decisions", () => {
		const parsed = parseSpecYaml(DEFAULT_SPEC_YAML);
		assert.ok(parsed.spec);
		const result = buildSpecCanvasItems({
			mode: "overview",
			spec: parsed.spec,
			specTitle: "タスク管理",
			findings: [
				{
					id: "f1",
					perspective: "exception_edge",
					severity: "blocker",
					title: "タイムアウト時処理欠落",
					missingFlowOrUseCase: "再試行フローを追加",
					targetKeys: ["screen:create-task"],
					status: "open",
				},
			],
			decisions: [
				{
					id: "d1",
					perspective: "business_ops",
					topic: "通知方式",
					status: "open",
					question: "メール通知を行うか？",
					options: [
						{ id: "a", label: "メール通知", prosCons: "見落とし防止" },
						{ id: "b", label: "アプリ内のみ", prosCons: "実装簡潔" },
					],
					recommendedOptionId: "a",
					chosenOptionId: null,
					decisionSummary: "",
					relatedFindingIds: ["f1"],
					targetKeys: ["screen:create-task"],
				},
			],
			makeId: makeDeterministicId(),
		});
		assert.ok(result.boardTitle.includes("仕様俯瞰・ギャップマップ"));
		assertValidCanvasItems(result.items);
		assert.ok(result.items.some((i) => i.body.kind === "line"));
	});

	it("builds a valid side-by-side decision comparison board", () => {
		const result = buildSpecCanvasItems({
			mode: "decisions",
			spec: undefined,
			specTitle: "定期購読",
			decisionId: "d1",
			findings: [
				{
					id: "f1",
					perspective: "legal_compliance",
					severity: "blocker",
					title: "解約導線欠落",
					missingFlowOrUseCase: "即時解約画面を追加",
					targetKeys: ["spec:root"],
					status: "open",
				},
			],
			decisions: [
				{
					id: "d1",
					perspective: "legal_compliance",
					topic: "解約受付方式",
					status: "open",
					question: "マイページ完結にするか？",
					options: [
						{ id: "self", label: "マイページ即時解約", prosCons: "特商法・UX◎" },
						{ id: "mail", label: "窓口申請", prosCons: "初期工数低・法的リスク残" },
					],
					recommendedOptionId: "self",
					chosenOptionId: null,
					decisionSummary: "",
					relatedFindingIds: ["f1"],
					targetKeys: ["spec:root"],
				},
			],
			makeId: makeDeterministicId(),
		});
		assert.ok(result.boardTitle.includes("決定比較: 解約受付方式"));
		assertValidCanvasItems(result.items);
		assert.ok(result.items.some((i) => i.body.kind === "text" && i.body.text.includes("[AI推奨]")));
	});
});
