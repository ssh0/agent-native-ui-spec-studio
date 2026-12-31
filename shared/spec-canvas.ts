// Pure layout generator converting UI Spec Studio artifacts (screens, transitions,
// findings, and structured decisions) into `pi.canvas` board items.

import { uuidv7 } from "@earendil-works/pi-roam/v1";
import type { ItemId, NewItem } from "@earendil-works/pi-roam/v1/canvas";
import type { UiSpec } from "./spec-schema.ts";

type Palette = NewItem["style"]["color"];
type Fill = NewItem["style"]["fill"];
type StrokeWidth = NewItem["style"]["stroke"];
type Arrowheads = Extract<NewItem["body"], { kind: "line" }>["arrow"];

export const CANVAS_MODES = ["overview", "decisions"] as const;
export type CanvasDiagramMode = (typeof CANVAS_MODES)[number];

export type CanvasFindingInput = {
	id: string;
	perspective: string;
	severity: "blocker" | "warning" | "suggestion";
	title: string;
	missingFlowOrUseCase: string;
	targetKeys: string[];
	status: string;
};

export type CanvasDecisionInput = {
	id: string;
	perspective: string;
	topic: string;
	status: "open" | "decided" | "superseded";
	question: string;
	options: ReadonlyArray<{ id: string; label: string; prosCons: string }>;
	recommendedOptionId: string | null;
	chosenOptionId: string | null;
	decisionSummary: string;
	relatedFindingIds: string[];
	targetKeys: string[];
};

const MAX_BOARD_ITEMS = 450;
const MAX_ITEM_TEXT = 1800;

function truncate(text: string, max = MAX_ITEM_TEXT): string {
	const trimmed = text.trim();
	return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1)}…`;
}

function clampUnit(value: number): number {
	if (Number.isNaN(value)) return 0.5;
	if (value < 0) return 0;
	if (value > 1) return 1;
	return value;
}

const perspectiveLabel: Record<string, string> = {
	exception_edge: "例外・エッジ",
	user_journey: "ユーザ視点",
	business_ops: "業務・運用",
	legal_compliance: "法的・統制",
	consistency: "整合性",
};

/** Generates non-overlapping `pi.canvas` items for a spec overview or decision comparison board. */
export function buildSpecCanvasItems(input: {
	mode: CanvasDiagramMode;
	spec: UiSpec | undefined;
	specTitle: string;
	findings: ReadonlyArray<CanvasFindingInput>;
	decisions: ReadonlyArray<CanvasDecisionInput>;
	decisionId?: string;
	makeId?: () => ItemId;
}): { boardTitle: string; items: NewItem[] } {
	const nextId = input.makeId ?? (() => uuidv7() as ItemId);
	const items: NewItem[] = [];

	const push = (item: NewItem) => {
		if (items.length < MAX_BOARD_ITEMS) items.push(item);
	};

	const rect = (
		x: number,
		y: number,
		w: number,
		h: number,
		color: Palette,
		fill: Fill = "tint",
		stroke: StrokeWidth = "medium",
	) => {
		push({
			id: nextId(),
			x,
			y,
			w: Math.max(w, 8),
			h: Math.max(h, 8),
			rotation: 0,
			style: { color, stroke, fill },
			body: { kind: "rect" },
		});
	};

	const text = (x: number, y: number, w: number, h: number, content: string, size = 16, color: Palette = "ink") => {
		const cleaned = truncate(content);
		if (!cleaned) return;
		push({
			id: nextId(),
			x,
			y,
			w: Math.max(w, 16),
			h: Math.max(h, 16),
			rotation: 0,
			style: { color, stroke: "thin", fill: "none" },
			body: { kind: "text", text: cleaned, size },
		});
	};

	const arrow = (
		ax: number,
		ay: number,
		bx: number,
		by: number,
		color: Palette = "gray",
		head: Arrowheads = "end",
	) => {
		const minX = Math.min(ax, bx);
		const minY = Math.min(ay, by);
		const dx = Math.abs(bx - ax);
		const dy = Math.abs(by - ay);
		const w = Math.max(dx, 4);
		const h = Math.max(dy, 4);
		const x1 = dx < 1 ? 0.5 : clampUnit((ax - minX) / w);
		const y1 = dy < 1 ? 0.5 : clampUnit((ay - minY) / h);
		const x2 = dx < 1 ? 0.5 : clampUnit((bx - minX) / w);
		const y2 = dy < 1 ? 0.5 : clampUnit((by - minY) / h);
		push({
			id: nextId(),
			x: minX,
			y: minY,
			w,
			h,
			rotation: 0,
			style: { color, stroke: "medium", fill: "none" },
			body: { kind: "line", x1, y1, x2, y2, arrow: head },
		});
	};

	const card = (
		x: number,
		y: number,
		w: number,
		h: number,
		color: Palette,
		heading: string,
		bodyText: string,
		opts?: { fill?: Fill; stroke?: StrokeWidth; headingSize?: number; bodySize?: number },
	) => {
		rect(x, y, w, h, color, opts?.fill ?? "tint", opts?.stroke ?? "medium");
		text(x + 14, y + 12, w - 28, 36, heading, opts?.headingSize ?? 16, "ink");
		if (bodyText.trim()) {
			text(x + 14, y + 48, w - 28, Math.max(h - 60, 24), bodyText, opts?.bodySize ?? 13, "ink");
		}
	};

	const openFindings = input.findings.filter((f) => f.status === "open");
	const openDecisionsCount = input.decisions.filter((d) => d.status === "open").length;
	const decidedCount = input.decisions.filter((d) => d.status === "decided").length;
	const title = input.spec?.title || input.specTitle || "UI仕様書";

	if (input.mode === "decisions") {
		const targetDecisions = input.decisionId
			? input.decisions.filter((d) => d.id === input.decisionId)
			: input.decisions.filter((d) => d.status === "open").length > 0
				? input.decisions.filter((d) => d.status === "open")
				: input.decisions;
		const shown = targetDecisions.slice(0, 4);
		const boardTitle =
			shown.length === 1 && input.decisionId
				? `決定比較: ${truncate(shown[0]!.topic, 40)}`
				: `${title} — 決定論点・選択肢比較`;

		card(
			0,
			0,
			960,
			80,
			"blue",
			boardTitle,
			`対象論点: ${shown.length}件 ／ 気になる選択肢に〇やコメントを書き、Canvas の「Send to agent」で仕様案へ反映できます。`,
			{ headingSize: 20, bodySize: 13 },
		);

		let topicY = 120;
		const findingsById = new Map(input.findings.map((f) => [f.id, f]));

		if (shown.length === 0) {
			card(
				0,
				topicY,
				640,
				120,
				"gray",
				"表示できる決定論点がありません",
				"先に監査または過去チャット検索から決定論点を登録してください。",
			);
			return { boardTitle, items };
		}

		for (const decision of shown) {
			const headerColor: Palette =
				decision.status === "decided" ? "green" : decision.status === "superseded" ? "gray" : "yellow";
			const statusWord =
				decision.status === "decided" ? "決定済み" : decision.status === "superseded" ? "見直し済み" : "未決";
			card(
				0,
				topicY,
				960,
				120,
				headerColor,
				`[${statusWord} / ${perspectiveLabel[decision.perspective] ?? decision.perspective}] ${decision.topic}`,
				decision.question + (decision.decisionSummary ? `\n決定: ${decision.decisionSummary}` : ""),
				{ headingSize: 17, bodySize: 13, stroke: "thick" },
			);

			const linked = decision.relatedFindingIds
				.map((id) => findingsById.get(id))
				.filter((f): f is CanvasFindingInput => f !== undefined)
				.slice(0, 2);
			linked.forEach((finding, fIdx) => {
				const fy = topicY + fIdx * 130;
				const fColor: Palette = finding.severity === "blocker" ? "red" : "orange";
				card(
					-360,
					fy,
					300,
					112,
					fColor,
					`指摘: ${finding.title}`,
					finding.missingFlowOrUseCase || `対象: ${finding.targetKeys.join(", ")}`,
					{ headingSize: 14, bodySize: 12 },
				);
				arrow(-60, fy + 56, 0, topicY + 60, fColor);
			});

			const options = decision.options.slice(0, 3);
			options.forEach((opt, optIdx) => {
				const ox = optIdx * 330;
				const oy = topicY + 152;
				const isChosen = decision.chosenOptionId === opt.id;
				const isRec = decision.recommendedOptionId === opt.id;
				const optColor: Palette = isChosen ? "green" : isRec ? "blue" : "gray";
				const badge = isChosen ? "[採択] " : isRec ? "[AI推奨] " : "";
				card(ox, oy, 300, 170, optColor, `${badge}${opt.label}`, opt.prosCons, {
					headingSize: 15,
					bodySize: 12,
					stroke: isChosen || isRec ? "thick" : "medium",
				});
				arrow(ox + 150, topicY + 120, ox + 150, oy, optColor);
			});

			card(
				1000,
				topicY,
				320,
				322,
				"violet",
				"手書き・メモ欄",
				"懸念・条件・別案をここにメモまたは手書きし、Send to agent で反映してください。",
				{ fill: "none", stroke: "medium", headingSize: 15, bodySize: 12 },
			);

			topicY += 390;
		}
		return { boardTitle, items };
	}

	// Overview mode: Screens + transitions, open findings, active decisions.
	const boardTitle = `${title} — 仕様俯瞰・ギャップマップ`;
	const screens = input.spec?.screens.slice(0, 12) ?? [];
	const outgoingCount = new Map<string, number>();
	for (const transition of input.spec?.transitions ?? []) {
		outgoingCount.set(transition.from, (outgoingCount.get(transition.from) ?? 0) + 1);
	}

	const bannerWidth = Math.max(1120, Math.min(screens.length, 4) * 320);
	card(
		0,
		0,
		bannerWidth,
		88,
		"blue",
		boardTitle,
		`画面: ${input.spec?.screens.length ?? 0} ／ 未対応指摘: ${openFindings.length}件 ／ 未決論点: ${openDecisionsCount}件 ／ 決定済み: ${decidedCount}件`,
		{ headingSize: 21, bodySize: 13 },
	);

	text(0, 108, 360, 28, "画面・状態遷移マップ", 16, "blue");
	const screenPositions = new Map<string, { x: number; y: number; w: number; h: number }>();
	const screenCols = 4;
	const screenW = 260;
	const screenH = 148;
	const screenGapX = 60;
	const screenGapY = 60;
	const screenStartY = 140;

	screens.forEach((screen, idx) => {
		const col = idx % screenCols;
		const row = Math.floor(idx / screenCols);
		const x = col * (screenW + screenGapX);
		const y = screenStartY + row * (screenH + screenGapY);
		screenPositions.set(screen.id, { x, y, w: screenW, h: screenH });

		const key = `screen:${screen.id}`;
		const screenFindings = openFindings.filter((f) => f.targetKeys.includes(key));
		const hasBlocker = screenFindings.some((f) => f.severity === "blocker");
		const hasWarning = screenFindings.some((f) => f.severity === "warning");
		const isDeadEnd = (input.spec?.screens.length ?? 0) > 1 && (outgoingCount.get(screen.id) ?? 0) === 0;
		const hasStateTransitions = screen.stateFlow.transitions.length > 0;

		const color: Palette =
			hasBlocker || isDeadEnd
				? "red"
				: hasWarning
					? "orange"
					: hasStateTransitions && screenFindings.length === 0
						? "green"
						: "blue";
		const details = [
			`コンポーネント: ${screen.components.length} / 状態: ${screen.stateFlow.states.length}`,
			screenFindings.length > 0 ? `未対応指摘: ${screenFindings.length}件` : "",
			isDeadEnd ? "遷移先なし（行き止まり）" : "",
		]
			.filter(Boolean)
			.join("\n");
		card(x, y, screenW, screenH, color, screen.title, details, { headingSize: 15, bodySize: 12 });
	});

	for (const transition of input.spec?.transitions.slice(0, 24) ?? []) {
		const from = screenPositions.get(transition.from);
		const to = screenPositions.get(transition.to);
		if (!from || !to) continue;
		if (from.x < to.x) {
			arrow(from.x + from.w, from.y + from.h / 2, to.x, to.y + to.h / 2, "gray");
		} else if (from.x > to.x) {
			arrow(from.x, from.y + from.h * 0.72, to.x + to.w, to.y + to.h * 0.72, "gray");
		} else {
			arrow(from.x + from.w / 2, from.y + from.h, to.x + to.w / 2, to.y, "gray");
		}
	}

	const screenRows = Math.max(1, Math.ceil(screens.length / screenCols));
	let cursorY = screenStartY + screenRows * (screenH + screenGapY) + 16;

	text(0, cursorY, 420, 28, "未対応のヌケモレ指摘", 16, "red");
	cursorY += 34;

	const gapCards = openFindings.slice(0, 9).map((f) => ({
		color: (f.severity === "blocker" ? "red" : f.severity === "warning" ? "orange" : "gray") as Palette,
		heading: `[${perspectiveLabel[f.perspective] ?? f.perspective}] ${f.title}`,
		body: f.missingFlowOrUseCase || f.targetKeys.join(", "),
	}));

	if (gapCards.length === 0) {
		card(
			0,
			cursorY,
			360,
			110,
			"green",
			"未対応の指摘はありません",
			"引き続き定期的な多観点監査で品質を維持できます。",
		);
		cursorY += 150;
	} else {
		gapCards.forEach((gap, idx) => {
			const col = idx % 3;
			const row = Math.floor(idx / 3);
			card(col * 370, cursorY + row * 170, 340, 146, gap.color, gap.heading, gap.body, {
				headingSize: 14,
				bodySize: 12,
			});
		});
		cursorY += Math.ceil(gapCards.length / 3) * 170 + 20;
	}

	text(0, cursorY, 420, 28, "決定論点・合意済み事項", 16, "green");
	cursorY += 34;
	const shownDecisions = [
		...input.decisions.filter((d) => d.status === "open"),
		...input.decisions.filter((d) => d.status === "decided"),
	].slice(0, 6);

	if (shownDecisions.length === 0) {
		card(0, cursorY, 360, 110, "gray", "決定論点は未登録です", "監査・過去チャット検索から論点を追加できます。");
		cursorY += 140;
	} else {
		shownDecisions.forEach((dec, idx) => {
			const col = idx % 3;
			const row = Math.floor(idx / 3);
			const isDecided = dec.status === "decided";
			card(
				col * 370,
				cursorY + row * 150,
				340,
				126,
				isDecided ? "green" : "yellow",
				`[${isDecided ? "決定済み" : "未決"}] ${dec.topic}`,
				isDecided ? dec.decisionSummary : dec.question,
				{ headingSize: 14, bodySize: 12 },
			);
		});
		cursorY += Math.ceil(shownDecisions.length / 3) * 150 + 20;
	}

	card(
		0,
		cursorY,
		1080,
		100,
		"violet",
		"レビューメモ・追加要望欄",
		"気付きや修正指示をこの周辺に手書きまたはテキストで追加し、Canvas の「Send to agent」からチャットへ送信してください。",
		{ fill: "none", headingSize: 15, bodySize: 12 },
	);

	return { boardTitle, items };
}
