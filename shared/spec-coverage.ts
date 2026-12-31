// Deterministic multi-perspective coverage & domain-signal analyzer for UI Spec Studio.
// Pure domain module with zero framework imports: surfaces structural gaps across
// exception/edge cases, user journeys, business/ops workflows, and legal/compliance signals.

import { flowNodePerformer, isFlowStep, type UiSpec } from "./spec-schema.ts";

export type AuditPerspective = "exception_edge" | "user_journey" | "business_ops" | "legal_compliance" | "consistency";

export type FindingSeverity = "blocker" | "warning" | "suggestion";

export type CoverageGap = {
	code: string;
	perspective: AuditPerspective;
	severity: FindingSeverity;
	title: string;
	detail: string;
	missingFlowOrUseCase: string;
	targetKeys: string[];
};

export type DomainSignal = {
	kind: "personal_data" | "payment_contract" | "external_integration" | "multi_role_governance";
	label: string;
	matchedTerms: string[];
	checkPrompts: string[];
};

export type CoverageMetrics = {
	flowStepsTotal: number;
	flowStepsLinkedToUseCase: number;
	useCasesTotal: number;
	useCasesLinkedFromFlow: number;
	useCasesWithExceptionBranch: number;
	actorsTotal: number;
	actorsInUseCases: number;
	externalSystemsTotal: number;
	externalSystemsInFlows: number;
	screensTotal: number;
	screensWithStateFlow: number;
	deadEndScreenIds: string[];
	requiredFieldsTotal: number;
};

export type AuditLensRubric = {
	perspective: AuditPerspective;
	label: string;
	subagentName: string;
	focusPoints: string[];
};

export type CoverageReport = {
	valid: boolean;
	metrics: CoverageMetrics;
	domainSignals: DomainSignal[];
	gaps: CoverageGap[];
	auditLenses: AuditLensRubric[];
};

const targetKey = (...parts: string[]) => JSON.stringify(parts);

const PERSONAL_DATA_RE =
	/メール|email|氏名|名前|電話|住所|個人情報|会員|アカウント|ユーザー|パスワード|認証|ログイン|プロフィール/gi;
const PAYMENT_CONTRACT_RE = /決済|課金|請求|支払|注文|購入|返金|キャンセル|契約|プラン|料金|価格|サブスク|領収書/gi;
const EXTERNAL_INTEGRATION_RE = /外部|通知|メール送信|webhook|api|連携|公開|共有|エクスポート|インポート/gi;
const GOVERNANCE_RE = /管理者|承認|権限|ロール|監査|運営|オペレータ/gi;

const PERSONAL_DATA_COVERED_RE =
	/同意|利用規約|プライバシー|退会|データ削除|アカウント削除|個人情報.{0,6}削除|開示|保存期間|保持期間|認証|ログイン/i;
const PAYMENT_COVERED_RE =
	/返金|キャンセル|解約|特商法|特定商取引|領収書|請求書|決済.{0,4}失敗|課金.{0,4}失敗|注文.{0,4}取消|契約.{0,4}解除/i;
const AUTHZ_AUDIT_COVERED_RE = /権限|認可|監査|履歴|アクセス拒否|403|操作ログ/i;
const LIFECYCLE_CREATE_RE = /登録|作成|新規|申請|注文|予約|追加/i;
const LIFECYCLE_MANAGE_RE = /一覧|詳細|確認|閲覧|検索|変更|編集|更新|キャンセル|取消|削除|退会|解除/i;

export const AUDIT_LENSES: AuditLensRubric[] = [
	{
		perspective: "exception_edge",
		label: "例外・エッジケース",
		subagentName: "audit-exceptions",
		focusPoints: [
			"通信エラー・タイムアウト・外部障害時のリトライ／フォールバック手順",
			"バリデーション違反・境界値・重複登録・同時更新（競合）・二重送信防止",
			"途中離脱・キャンセル・ロールバックと部分成功の復旧",
			"画面ごとの読み込み中（loading）・0件（empty）・エラー（error）・権限なし状態",
		],
	},
	{
		perspective: "user_journey",
		label: "ユーザ視点の抜け業務・UC",
		subagentName: "audit-user",
		focusPoints: [
			"登録／作成だけで終わっていないか（一覧・検索・詳細・編集・取消・削除）",
			"行き止まり画面・戻り導線やキャンセル動線の欠落",
			"ステータス確認・完了通知・リマインド・履歴閲覧・問い合わせ導線",
			"定義済みアクターに未紐付けのオンボーディング／日常業務ユースケース",
		],
	},
	{
		perspective: "business_ops",
		label: "業務・運用視点の抜け業務・UC",
		subagentName: "audit-ops",
		focusPoints: [
			"業務フローの各ステップにユースケース・画面が紐付いているか",
			"承認・差戻し・却下・エスカレーション・代理対応の経路",
			"外部システム障害時の手動代替運用・再送・突合（リコンサイル）",
			"マスタ管理・ロール／権限付与・異常検知・日次/月次運用の抜け",
		],
	},
	{
		perspective: "legal_compliance",
		label: "法的・権限・コンプライアンス",
		subagentName: "audit-legal",
		focusPoints: [
			"個人情報の利用同意・プライバシーポリシー・退会／削除・開示／エクスポート",
			"課金・契約・決済における特商法表記・キャンセル／返金・領収書・解約導線",
			"ロール境界・認可エラー処理・最小権限原則",
			"重要操作の監査ログ・証跡保持・本人確認／二要素認証の要否",
		],
	},
];

function collectMatches(text: string, regex: RegExp): string[] {
	const found = new Set<string>();
	for (const match of text.matchAll(new RegExp(regex.source, regex.flags))) {
		if (match[0]) found.add(match[0]);
	}
	return [...found].slice(0, 10);
}

function collectSpecText(spec: UiSpec): string {
	const chunks: string[] = [spec.title, spec.notes ?? "", spec.domain.notes ?? ""];
	for (const item of spec.domain.actors) chunks.push(item.title, item.description, item.notes ?? "");
	for (const item of spec.domain.externalSystems) chunks.push(item.title, item.description, item.notes ?? "");
	for (const entity of spec.domain.entities) {
		chunks.push(entity.title, entity.description ?? "", entity.notes ?? "");
		for (const field of entity.fields) chunks.push(field.title, field.type, field.notes ?? "");
	}
	for (const term of spec.domain.terms) chunks.push(term.title, term.definition, term.notes ?? "");
	for (const flow of spec.flows) {
		chunks.push(flow.title, flow.goal ?? "", flow.notes ?? "");
		for (const step of flow.steps) {
			if ("title" in step) chunks.push(step.title);
			chunks.push(step.notes ?? "");
		}
	}
	for (const uc of spec.useCases) {
		chunks.push(uc.title, uc.notes ?? "", ...uc.preconditions, ...uc.postconditions);
		for (const step of uc.steps) chunks.push(step.title, step.notes ?? "");
		for (const branch of uc.branches) chunks.push(branch.condition, branch.outcome, branch.notes ?? "");
	}
	for (const screen of spec.screens) {
		chunks.push(screen.title, screen.description ?? "", screen.notes ?? "");
		for (const comp of screen.components) {
			chunks.push(comp.label ?? "", comp.content ?? "", comp.action ?? "", comp.notes ?? "");
		}
	}
	return chunks.join("\n");
}

function collectUseCaseAndFlowText(spec: UiSpec): string {
	const chunks: string[] = [];
	for (const flow of spec.flows) {
		chunks.push(flow.title, flow.goal ?? "", flow.notes ?? "");
		for (const step of flow.steps) {
			if ("title" in step) chunks.push(step.title);
			chunks.push(step.notes ?? "");
		}
	}
	for (const uc of spec.useCases) {
		chunks.push(uc.title, uc.notes ?? "", ...uc.preconditions, ...uc.postconditions);
		for (const step of uc.steps) chunks.push(step.title, step.notes ?? "");
		for (const branch of uc.branches) chunks.push(branch.condition, branch.outcome, branch.notes ?? "");
	}
	return chunks.join("\n");
}

function actorRefIdsFromSet(
	spec: UiSpec,
	ref: { kind: "actor" | "term"; id: string },
	visited = new Set<string>(),
): string[] {
	if (ref.kind === "actor") return [ref.id];
	if (visited.has(ref.id)) return [];
	visited.add(ref.id);
	const term = spec.domain.terms.find((t) => t.id === ref.id);
	if (!term?.actorSet) return [];
	const walk = (expr: unknown): string[] => {
		if (!expr || typeof expr !== "object") return [];
		if ("operands" in expr && Array.isArray(expr.operands)) {
			return expr.operands.flatMap((op) => walk(op));
		}
		if ("kind" in expr && "id" in expr && (expr.kind === "actor" || expr.kind === "term")) {
			return actorRefIdsFromSet(spec, { kind: expr.kind, id: String(expr.id) }, visited);
		}
		return [];
	};
	return walk(term.actorSet);
}

export function analyzeSpecCoverage(spec: UiSpec): CoverageReport {
	const gaps: CoverageGap[] = [];
	const domainSignals: DomainSignal[] = [];

	const allText = collectSpecText(spec);
	const behaviorText = collectUseCaseAndFlowText(spec);

	// Track which use cases are linked from flows, and which flows touch external systems.
	let flowStepsTotal = 0;
	let flowStepsLinkedToUseCase = 0;
	const linkedUseCaseIds = new Set<string>();
	const useCasesTouchingExternalSystem = new Set<string>();
	const externalSystemsInFlows = new Set<string>();

	for (const flow of spec.flows) {
		const edges =
			flow.edges ??
			flow.steps.slice(1).map((node, index) => ({
				from: flow.steps[index].id,
				to: node.id,
				label: undefined,
			}));
		const flowExternalSystems = new Set<string>();
		const humanActorSets = new Set<string>();
		let hasBranchNode = false;

		for (const node of flow.steps) {
			if (isFlowStep(node)) {
				flowStepsTotal += 1;
				if (node.useCase) {
					flowStepsLinkedToUseCase += 1;
					linkedUseCaseIds.add(node.useCase);
				} else {
					gaps.push({
						code: "FLOW_STEP_NO_USE_CASE",
						perspective: "business_ops",
						severity: "warning",
						title: `業務ステップ「${node.title}」にユースケースが未紐付け`,
						detail: `業務フロー「${flow.title}」内のステップ「${node.title}」に対応するシステム／画面のユースケース（useCase）が定義されていません。`,
						missingFlowOrUseCase: `「${node.title}」を実行するための画面操作・エラー処理を含むユースケースを追加して紐付けてください。`,
						targetKeys: [targetKey("flowStep", flow.id, node.id)],
					});
				}
				if (node.performer.kind === "externalSystem") {
					externalSystemsInFlows.add(node.performer.id);
					flowExternalSystems.add(node.performer.id);
				} else {
					humanActorSets.add(JSON.stringify(node.performer.refs));
				}
			} else if (node.kind === "branch") {
				hasBranchNode = true;
				const outgoing = edges.filter((edge) => edge.from === node.id);
				if (outgoing.length < 2) {
					gaps.push({
						code: "FLOW_BRANCH_INCOMPLETE",
						perspective: "exception_edge",
						severity: "warning",
						title: `分岐ノード「${node.title}」の出口が不足`,
						detail: `業務フロー「${flow.title}」の分岐「${node.title}」から伸びる接続が ${outgoing.length} 本しかありません。`,
						missingFlowOrUseCase:
							"正常系・否認／差戻し／失敗系など最低 2 方向の分岐先と条件ラベルを定義してください。",
						targetKeys: [targetKey("flowControlNode", flow.id, node.id)],
					});
				} else if (outgoing.some((edge) => !edge.label?.trim())) {
					gaps.push({
						code: "FLOW_BRANCH_UNLABELED",
						perspective: "exception_edge",
						severity: "suggestion",
						title: `分岐ノード「${node.title}」に条件ラベル未設定の接続あり`,
						detail: `業務フロー「${flow.title}」の分岐「${node.title}」の出口に条件ラベルが空の接続があります。`,
						missingFlowOrUseCase: "各分岐の判定条件（例: 承認／差戻し／エラー）をラベルに明記してください。",
						targetKeys: [targetKey("flowControlNode", flow.id, node.id)],
					});
				}
			}
		}

		if (flowExternalSystems.size > 0) {
			for (const node of flow.steps) {
				if (isFlowStep(node) && node.useCase) useCasesTouchingExternalSystem.add(node.useCase);
			}
			if (!hasBranchNode) {
				gaps.push({
					code: "EXTERNAL_SYSTEM_NO_FALLBACK",
					perspective: "business_ops",
					severity: "warning",
					title: `外部システム連携フロー「${flow.title}」に障害時分岐がない`,
					detail: `業務フロー「${flow.title}」は外部システムを呼び出していますが、分岐・失敗時のフォールバックや再送／手動代替運用が定義されていません。`,
					missingFlowOrUseCase:
						"外部システム障害・タイムアウト時の再試行、通知、または運用担当による手動対応フローを追加してください。",
					targetKeys: [targetKey("flow", flow.id)],
				});
			}
		}

		if (humanActorSets.size >= 2 && !hasBranchNode) {
			gaps.push({
				code: "FLOW_HANDOFF_NO_REMAND",
				perspective: "business_ops",
				severity: "suggestion",
				title: `複数ロール間の引き継ぎフロー「${flow.title}」に差戻し経路がない`,
				detail: `業務フロー「${flow.title}」では複数ロールが作業を引き継ぎますが、差戻し・却下・確認依頼の分岐が見当たりません。`,
				missingFlowOrUseCase:
					"内容不備時の差戻し・却下・再申請、および担当者への通知フローの要否を確認してください。",
				targetKeys: [targetKey("flow", flow.id)],
			});
		}

		// Ensure performer lookup works for control nodes too (counts external systems only on steps above).
		for (const node of flow.steps) {
			const perf = flowNodePerformer(node);
			if (perf?.kind === "externalSystem") externalSystemsInFlows.add(perf.id);
		}
	}

	// External systems defined in domain but unused in any flow.
	for (const ext of spec.domain.externalSystems) {
		if (!externalSystemsInFlows.has(ext.id)) {
			gaps.push({
				code: "EXTERNAL_SYSTEM_UNUSED",
				perspective: "business_ops",
				severity: "warning",
				title: `外部システム「${ext.title}」がどの業務フローにも未登場`,
				detail: `データ・用語で定義された外部システム「${ext.title}」の連携タイミング・失敗時の扱いが業務フローに記述されていません。`,
				missingFlowOrUseCase: `「${ext.title}」と連携する業務ステップおよび障害時リカバリ手順を業務フローに追加してください。`,
				targetKeys: [targetKey("externalSystems", ext.id)],
			});
		}
	}

	// Use cases coverage: exception branches, flow linkage, actor coverage.
	let useCasesWithExceptionBranch = 0;
	const actorsInUseCases = new Set<string>();
	const entityTitlesInCreateUCs = new Set<string>();
	let hasManageLifecycleUC = false;

	for (const uc of spec.useCases) {
		if (LIFECYCLE_MANAGE_RE.test(uc.title)) hasManageLifecycleUC = true;
		if (LIFECYCLE_CREATE_RE.test(uc.title)) {
			for (const entityId of uc.entities) entityTitlesInCreateUCs.add(entityId);
		}
		for (const actorRef of uc.actors) {
			for (const resolved of actorRefIdsFromSet(spec, actorRef)) actorsInUseCases.add(resolved);
		}
		const hasException = uc.branches.some((branch) => branch.kind === "exception");
		if (hasException) {
			useCasesWithExceptionBranch += 1;
		} else if (uc.steps.length > 0) {
			const isCritical = useCasesTouchingExternalSystem.has(uc.id) || LIFECYCLE_CREATE_RE.test(uc.title);
			gaps.push({
				code: "UC_NO_EXCEPTION_BRANCH",
				perspective: "exception_edge",
				severity: isCritical ? "blocker" : "warning",
				title: `ユースケース「${uc.title}」に例外分岐がない`,
				detail: `「${uc.title}」に kind: exception の分岐が 1 件も定義されていません。`,
				missingFlowOrUseCase:
					"入力バリデーション失敗、通信エラー／タイムアウト、権限不足、競合更新（二重送信）などの例外ケースと復帰先を追加してください。",
				targetKeys: [targetKey("useCase", uc.id)],
			});
		}
		if (spec.flows.length > 0 && !linkedUseCaseIds.has(uc.id)) {
			gaps.push({
				code: "USE_CASE_NOT_IN_FLOW",
				perspective: "business_ops",
				severity: "suggestion",
				title: `ユースケース「${uc.title}」がどの業務フローからも未参照`,
				detail: `「${uc.title}」は業務フロー上の位置づけ（前後業務・担当者）が未紐付けです。`,
				missingFlowOrUseCase: "該当ユースケースがどの業務フローのどのステップで発生するかを紐付けてください。",
				targetKeys: [targetKey("useCase", uc.id)],
			});
		}
	}

	// Actors not modeled in any use case.
	for (const actor of spec.domain.actors) {
		if (!actorsInUseCases.has(actor.id)) {
			gaps.push({
				code: "ACTOR_NO_USE_CASE",
				perspective: "user_journey",
				severity: "warning",
				title: `アクター「${actor.title}」のユースケースが未定義`,
				detail: `定義済みアクター「${actor.title}」がどのユースケースの actors にも含まれていません。`,
				missingFlowOrUseCase: `「${actor.title}」の視点で必要な業務・画面ユースケース（申請・確認・承認・運用など）を追加してください。`,
				targetKeys: [targetKey("actors", actor.id)],
			});
		}
	}

	// Lifecycle completeness heuristic for entities created by use cases.
	if (entityTitlesInCreateUCs.size > 0 && !hasManageLifecycleUC) {
		for (const entityId of entityTitlesInCreateUCs) {
			const entity = spec.domain.entities.find((item) => item.id === entityId);
			if (!entity) continue;
			gaps.push({
				code: "ENTITY_LIFECYCLE_NARROW",
				perspective: "user_journey",
				severity: "suggestion",
				title: `エンティティ「${entity.title}」の変更・取消・参照ユースケースが不足の可能性`,
				detail: `「${entity.title}」の作成／登録ユースケースはありますが、一覧・詳細確認・変更・取消・削除に関するユースケースが見当たりません。`,
				missingFlowOrUseCase: `ユーザが登録後の「${entity.title}」を確認・修正・キャンセル／削除するユースケースの要否を検討してください。`,
				targetKeys: [targetKey("entities", entity.id)],
			});
		}
	}

	// Screen state flows & dead-end / isolated screen detection.
	let screensWithStateFlow = 0;
	const deadEndScreenIds: string[] = [];
	const incomingCount = new Map<string, number>();
	const outgoingCount = new Map<string, number>();
	for (const screen of spec.screens) {
		incomingCount.set(screen.id, 0);
		outgoingCount.set(screen.id, 0);
	}
	for (const t of spec.transitions) {
		outgoingCount.set(t.from, (outgoingCount.get(t.from) ?? 0) + 1);
		incomingCount.set(t.to, (incomingCount.get(t.to) ?? 0) + 1);
	}

	for (const screen of spec.screens) {
		const hasInteractive = screen.components.some((c) =>
			["input", "select", "toggle", "button", "list"].includes(c.type),
		);
		if (screen.stateFlow.states.length > 0) {
			screensWithStateFlow += 1;
			const stateIncoming = new Set<string>();
			if (screen.stateFlow.initial) stateIncoming.add(screen.stateFlow.initial);
			for (const st of screen.stateFlow.transitions) stateIncoming.add(st.to);
			for (const st of screen.stateFlow.states) {
				if (!stateIncoming.has(st.id)) {
					gaps.push({
						code: "SCREEN_UNREACHABLE_STATE",
						perspective: "exception_edge",
						severity: "warning",
						title: `画面「${screen.title}」の状態「${st.title}」に到達経路がない`,
						detail: `画面「${screen.title}」の stateFlow において、状態「${st.title}」は初期状態ではなく遷移先にも含まれていません。`,
						missingFlowOrUseCase: `「${st.title}」へ遷移するトリガーと戻り遷移を定義してください。`,
						targetKeys: [targetKey("screenState", screen.id, st.id)],
					});
				}
			}
		} else if (hasInteractive) {
			gaps.push({
				code: "SCREEN_NO_STATE_FLOW",
				perspective: "exception_edge",
				severity: "suggestion",
				title: `画面「${screen.title}」に状態遷移（loading / error / empty）が未定義`,
				detail: `操作・一覧部品を持つ画面「${screen.title}」に stateFlow が定義されていません。`,
				missingFlowOrUseCase:
					"初期表示・読み込み中・0件（empty）・送信中・エラー／再試行などの画面状態を定義してください。",
				targetKeys: [targetKey("screen", screen.id)],
			});
		}

		if (spec.screens.length > 1) {
			const inc = incomingCount.get(screen.id) ?? 0;
			const out = outgoingCount.get(screen.id) ?? 0;
			if (inc === 0 && out === 0) {
				deadEndScreenIds.push(screen.id);
				gaps.push({
					code: "SCREEN_ISOLATED",
					perspective: "user_journey",
					severity: "warning",
					title: `画面「${screen.title}」が画面遷移から孤立`,
					detail: `画面「${screen.title}」への遷移・からの遷移がともに 0 件です。`,
					missingFlowOrUseCase:
						"どの画面から到達し、完了／キャンセル後にどこへ戻るかを画面遷移に追加してください。",
					targetKeys: [targetKey("screen", screen.id)],
				});
			} else if (inc > 0 && out === 0) {
				deadEndScreenIds.push(screen.id);
				gaps.push({
					code: "SCREEN_DEAD_END",
					perspective: "user_journey",
					severity: "warning",
					title: `画面「${screen.title}」に行き止まり（戻り遷移なし）`,
					detail: `画面「${screen.title}」へ遷移できますが、他の画面へ戻る／進む遷移がありません。`,
					missingFlowOrUseCase: "保存後・キャンセル時・エラー後に戻る画面遷移を追加してください。",
					targetKeys: [targetKey("screen", screen.id)],
				});
			}
		}
	}

	// Required fields count.
	let requiredFieldsTotal = 0;
	for (const entity of spec.domain.entities) {
		for (const field of entity.fields) {
			if (field.required) requiredFieldsTotal += 1;
		}
	}

	// Domain signals & legal/compliance checks.
	const personalMatches = collectMatches(allText, PERSONAL_DATA_RE);
	if (personalMatches.length > 0) {
		domainSignals.push({
			kind: "personal_data",
			label: "個人情報・アカウント・認証",
			matchedTerms: personalMatches,
			checkPrompts: [
				"個人情報・利用規約への同意取得タイミング",
				"退会・データ削除・開示／エクスポート手順と保持期間",
				"パスワードリセット・アカウントロック・セッション失効",
			],
		});
		if (!PERSONAL_DATA_COVERED_RE.test(behaviorText)) {
			gaps.push({
				code: "LEGAL_PERSONAL_DATA_LIFECYCLE",
				perspective: "legal_compliance",
				severity: "warning",
				title: "個人情報・認証に関する同意／削除／退会ユースケースが未定義の可能性",
				detail: `仕様内に「${personalMatches.slice(0, 4).join(" / ")}」が含まれますが、同意・プライバシー・退会／データ削除・認証に関する業務やユースケースが見当たりません。`,
				missingFlowOrUseCase:
					"利用規約／プライバシー同意、データ保持期間、退会・個人情報削除・開示対応の業務フローを検討してください。",
				targetKeys: ["spec:root"],
			});
		}
	}

	const paymentMatches = collectMatches(allText, PAYMENT_CONTRACT_RE);
	if (paymentMatches.length > 0) {
		domainSignals.push({
			kind: "payment_contract",
			label: "決済・課金・契約・注文",
			matchedTerms: paymentMatches,
			checkPrompts: [
				"特定商取引法に基づく表記・キャンセル／返品条件の明示",
				"決済失敗・二重決済・返金・部分取消・チャージバック時の業務フロー",
				"領収書／請求書発行・税率／端数処理・証跡保存期間",
			],
		});
		if (!PAYMENT_COVERED_RE.test(behaviorText)) {
			gaps.push({
				code: "LEGAL_COMMERCIAL_TRANSACTION",
				perspective: "legal_compliance",
				severity: "warning",
				title: "決済・契約のキャンセル／返金／決済失敗フローが未定義の可能性",
				detail: `仕様内に「${paymentMatches.slice(0, 4).join(" / ")}」が含まれますが、取消・返金・解約・特商法／領収書に関する業務やユースケースが見当たりません。`,
				missingFlowOrUseCase:
					"キャンセル・返金・解約・決済失敗時の補償業務と法的表示の確認項目を追加してください。",
				targetKeys: ["spec:root"],
			});
		}
	}

	const externalMatches = collectMatches(allText, EXTERNAL_INTEGRATION_RE);
	if (externalMatches.length > 0 || spec.domain.externalSystems.length > 0) {
		domainSignals.push({
			kind: "external_integration",
			label: "外部連携・通知・公開",
			matchedTerms: externalMatches.length > 0 ? externalMatches : spec.domain.externalSystems.map((e) => e.title),
			checkPrompts: [
				"外部サービスの障害・遅延・レート制限時の再試行と手動代替手順",
				"外部への情報送信範囲（第三者提供・委託先の同意と監査）",
				"送信・通知の重複抑止（冪等性）および配信失敗時の検知",
			],
		});
	}

	const governanceMatches = collectMatches(allText, GOVERNANCE_RE);
	if (spec.domain.actors.length >= 2 || governanceMatches.length > 0) {
		domainSignals.push({
			kind: "multi_role_governance",
			label: "複数ロール・権限・統制",
			matchedTerms: governanceMatches.length > 0 ? governanceMatches : spec.domain.actors.map((a) => a.title),
			checkPrompts: [
				"ロールごとの閲覧・作成・更新・承認・削除権限マトリクス",
				"権限不足時の画面表示（403／申請導線）とURL直打ち対策",
				"重要操作（承認・変更・削除・権限変更）の監査ログと改ざん防止",
			],
		});
		if (spec.domain.actors.length >= 2 && !AUTHZ_AUDIT_COVERED_RE.test(behaviorText)) {
			gaps.push({
				code: "LEGAL_AUTHZ_AND_AUDIT",
				perspective: "legal_compliance",
				severity: "suggestion",
				title: "複数ロール環境における権限境界・監査ログ方針が未明記",
				detail: `アクターが ${spec.domain.actors.length} 件定義されていますが、認可エラー処理や操作履歴（監査証跡）の要件が見当たりません。`,
				missingFlowOrUseCase:
					"権限外アクセス時の挙動、および重要操作の監査ログ記録対象・保持方針を明記してください。",
				targetKeys: ["spec:root"],
			});
		}
	}

	return {
		valid: true,
		metrics: {
			flowStepsTotal,
			flowStepsLinkedToUseCase,
			useCasesTotal: spec.useCases.length,
			useCasesLinkedFromFlow: linkedUseCaseIds.size,
			useCasesWithExceptionBranch,
			actorsTotal: spec.domain.actors.length,
			actorsInUseCases: actorsInUseCases.size,
			externalSystemsTotal: spec.domain.externalSystems.length,
			externalSystemsInFlows: externalSystemsInFlows.size,
			screensTotal: spec.screens.length,
			screensWithStateFlow,
			deadEndScreenIds,
			requiredFieldsTotal,
		},
		domainSignals,
		gaps,
		auditLenses: AUDIT_LENSES,
	};
}

function compactQueryPhrase(text: string): string {
	const cleaned = text.trim().replace(/[。．！？!?、,]+$/g, "");
	return cleaned.length > 28 ? cleaned.slice(0, 28) : cleaned;
}

/** Suggests up to 6 deduplicated specification search phrases for past-chat / cross-session mining. */
export function suggestContextQueries(
	spec: UiSpec | undefined,
	decisions: ReadonlyArray<{ topic: string; status: string }>,
	findings: ReadonlyArray<{ title: string; status: string }>,
): string[] {
	const candidates: string[] = [];
	for (const decision of decisions) {
		if (decision.status === "open") candidates.push(compactQueryPhrase(decision.topic));
	}
	for (const finding of findings) {
		if (finding.status === "open") candidates.push(compactQueryPhrase(finding.title));
	}
	if (spec) {
		candidates.push(compactQueryPhrase(spec.title));
		for (const useCase of spec.useCases) candidates.push(compactQueryPhrase(useCase.title));
		for (const flow of spec.flows) candidates.push(compactQueryPhrase(flow.title));
		for (const entity of spec.domain.entities) candidates.push(compactQueryPhrase(entity.title));
	}
	const seen = new Set<string>();
	const out: string[] = [];
	for (const item of candidates) {
		if (!item || seen.has(item)) continue;
		seen.add(item);
		out.push(item);
		if (out.length >= 6) break;
	}
	return out;
}
