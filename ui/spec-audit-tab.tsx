// Gap Audit & Structured Decision Log tab (`~audit`) for UI Spec Studio.
// Zero inline styles to satisfy Pi Roam's strict style-src 'self' CSP.

import type { ThingId } from "@earendil-works/pi-roam/v1";
import type { useAction } from "@earendil-works/pi-roam/v1/web";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo, useState } from "react";
import type {
	AuditFocus,
	AuditPerspective,
	CanvasDiagramMode,
	DecisionStatus,
	ExportCanvasBoardResult,
	FindingSeverity,
	FindingStatus,
	SearchPastDiscussionsResult,
	SpecCanvasBoardItem,
	SpecDecisionItem,
	SpecDocState,
	SpecFindingItem,
	TranscriptSearchHitItem,
} from "../contract.ts";
import { analyzeSpecCoverage, type CoverageGap, suggestContextQueries } from "../shared/spec-coverage.ts";
import { parseSpecYaml } from "../shared/spec-utils.ts";
import { Button } from "./primitives.tsx";

const perspectiveLabels: Record<AuditPerspective, string> = {
	exception_edge: "例外・エッジケース",
	user_journey: "ユーザ視点",
	business_ops: "業務・運用視点",
	legal_compliance: "法的・権限・統制",
	consistency: "整合性",
};

const severityLabels: Record<FindingSeverity, string> = {
	blocker: "重大",
	warning: "警告",
	suggestion: "提案",
};

const findingStatusLabels: Record<FindingStatus, string> = {
	open: "未対応",
	addressed: "対応済み",
	dismissed: "対象外",
};

const decisionStatusLabels: Record<DecisionStatus, string> = {
	open: "未決（要判断）",
	decided: "決定済み",
	superseded: "見直し済み",
};

const focusOptions: { value: AuditFocus; label: string }[] = [
	{ value: "all", label: "全観点（4並列サブエージェント監査）" },
	{ value: "exception_edge", label: "例外・エッジケース" },
	{ value: "user_journey", label: "ユーザ視点で抜けている業務・UC" },
	{ value: "business_ops", label: "業務・運用視点で抜けている業務・UC" },
	{ value: "legal_compliance", label: "法的・権限・コンプライアンス" },
];

const formatDate = (value: string | null) => {
	if (!value) return "—";
	const parsed = new Date(value);
	if (Number.isNaN(parsed.getTime())) return value;
	return new Intl.DateTimeFormat("ja-JP", { dateStyle: "short", timeStyle: "short" }).format(parsed);
};

export type AuditCan = {
	read?: {
		searchPastDiscussions: (
			args: { query?: string; limit?: number },
			ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0],
		) => Promise<SearchPastDiscussionsResult>;
	};
	audit?: {
		requestAudit: (
			args: { focus: AuditFocus; note?: string },
			ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0],
		) => Promise<{ sent: boolean; sessionId: string }>;
		requestContextMining: (
			args: { query?: string; note?: string },
			ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0],
		) => Promise<{ sent: boolean; sessionId: string }>;
	};
	review?: {
		reportFindings: (
			args: {
				findings: Array<{
					perspective: AuditPerspective;
					severity: FindingSeverity;
					title: string;
					detail: string;
					missingFlowOrUseCase?: string;
					targetKeys: string[];
				}>;
			},
			ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0],
		) => Promise<{ added: SpecFindingItem[] }>;
		updateFindingStatus: (
			args: {
				findingId: string;
				status: FindingStatus;
				resolutionNote?: string;
			},
			ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0],
		) => Promise<SpecFindingItem>;
	};
	propose?: {
		proposeDecision: (
			args: {
				perspective: AuditPerspective;
				topic: string;
				question: string;
				options: Array<{ id: string; label: string; prosCons: string }>;
				recommendedOptionId: string | null;
				targetKeys: string[];
				sourceRef?: string;
				relatedFindingIds?: string[];
			},
			ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0],
		) => Promise<SpecDecisionItem>;
		exportCanvasBoard?: (
			args: { mode: CanvasDiagramMode; decisionId?: string; title?: string },
			ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0],
		) => Promise<ExportCanvasBoardResult>;
	};
	edit?: {
		decideTopic: (
			args: {
				decisionId: string;
				status: "decided" | "superseded";
				chosenOptionId: string | null;
				decisionSummary: string;
				rationale: string;
				resolveRelatedFindings?: boolean;
			},
			ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0],
		) => Promise<SpecDecisionItem>;
	};
};

type NewDecisionDraft = {
	perspective: AuditPerspective;
	topic: string;
	question: string;
	optionALabel: string;
	optionAProsCons: string;
	optionBLabel: string;
	optionBProsCons: string;
	recommended: "a" | "b" | "";
	targetKeys: string;
	sourceRef: string;
	relatedFindingIds: string[];
};

const EMPTY_DRAFT: NewDecisionDraft = {
	perspective: "business_ops",
	topic: "",
	question: "",
	optionALabel: "",
	optionAProsCons: "",
	optionBLabel: "",
	optionBProsCons: "",
	recommended: "a",
	targetKeys: "spec:root",
	sourceRef: "",
	relatedFindingIds: [],
};

export function AuditAndDecisionsTab({
	doc,
	findings,
	decisions,
	canvasBoards,
	can,
	action,
}: {
	doc: SpecDocState;
	findings: SpecFindingItem[];
	decisions: SpecDecisionItem[];
	canvasBoards: SpecCanvasBoardItem[];
	can: AuditCan;
	action: ReturnType<typeof useAction>;
}) {
	const side = useSessionSide();
	const [focus, setFocus] = useState<AuditFocus>("all");
	const [auditNote, setAuditNote] = useState("");
	const [auditBanner, setAuditBanner] = useState("");

	const [searchQuery, setSearchQuery] = useState("");
	const [miningNote, setMiningNote] = useState("");
	const [searchResult, setSearchResult] = useState<SearchPastDiscussionsResult | null>(null);

	const [perspectiveFilter, setPerspectiveFilter] = useState<"all" | AuditPerspective>("all");
	const [findingStatusFilter, setFindingStatusFilter] = useState<"all" | FindingStatus>("open");
	const [decisionStatusFilter, setDecisionStatusFilter] = useState<"all" | DecisionStatus>("all");

	const [showNewDecision, setShowNewDecision] = useState(false);
	const [draft, setDraft] = useState<NewDecisionDraft>(EMPTY_DRAFT);

	const parsedSpec = useMemo(() => {
		if (!doc.yaml) return undefined;
		const parsed = parseSpecYaml(doc.yaml);
		return parsed.spec && parsed.issues.length === 0 ? parsed.spec : undefined;
	}, [doc.yaml]);

	const coverage = useMemo(() => (parsedSpec ? analyzeSpecCoverage(parsedSpec) : null), [parsedSpec]);
	const suggestedQueries = useMemo(
		() => suggestContextQueries(parsedSpec, decisions, findings),
		[parsedSpec, decisions, findings],
	);

	const filteredFindings = useMemo(
		() =>
			findings.filter(
				(item) =>
					(perspectiveFilter === "all" || item.perspective === perspectiveFilter) &&
					(findingStatusFilter === "all" || item.status === findingStatusFilter),
			),
		[findings, perspectiveFilter, findingStatusFilter],
	);

	const filteredDecisions = useMemo(
		() =>
			decisions.filter(
				(item) =>
					(perspectiveFilter === "all" || item.perspective === perspectiveFilter) &&
					(decisionStatusFilter === "all" || item.status === decisionStatusFilter),
			),
		[decisions, perspectiveFilter, decisionStatusFilter],
	);

	const openFindingsCount = findings.filter((f) => f.status === "open").length;
	const openDecisionsCount = decisions.filter((d) => d.status === "open").length;
	const decidedCount = decisions.filter((d) => d.status === "decided").length;

	const runCrossSessionSearch = async (overrideQuery?: string) => {
		const read = can.read;
		if (!read) return;
		const q = (overrideQuery ?? searchQuery).trim() || suggestedQueries[0] || "";
		if (!q) return;
		setSearchQuery(q);
		setAuditBanner("");
		const res = await action.run((ctx) => read.searchPastDiscussions({ query: q, limit: 10 }, ctx));
		if (res.kind === "done") {
			setSearchResult(res.value);
			if (!res.value.available) {
				setAuditBanner("過去セッション横断検索（pi.search）はこの環境または権限では利用できません。");
			}
		}
	};

	const triggerContextMining = async () => {
		const audit = can.audit;
		if (!audit) return;
		setAuditBanner("");
		const res = await action.run((ctx) =>
			audit.requestContextMining(
				{ query: searchQuery.trim() || undefined, note: miningNote.trim() || undefined },
				ctx,
			),
		);
		if (res.kind === "done") {
			setAuditBanner("会話履歴からの決定事項・矛盾マイニングをセッションのエージェントへ依頼しました。");
			setMiningNote("");
		}
	};

	const openDecisionFromHit = (hit: TranscriptSearchHitItem) => {
		setDraft({
			...EMPTY_DRAFT,
			perspective: "consistency",
			topic: hit.sessionTitle ? `${hit.sessionTitle}での合意事項` : "過去チャットで見つかった論点",
			question: hit.snippet.slice(0, 600),
			optionALabel: "仕様・決定台帳へ反映する",
			optionAProsCons: "過去合意との齟齬を解消できる",
			optionBLabel: "現行仕様を優先し見送る",
			optionBProsCons: "変更コストを抑えられる（理由記録が必要）",
			recommended: "a",
			targetKeys: "spec:root",
			sourceRef: `session/${hit.session}/entry-${hit.entry}`,
		});
		setShowNewDecision(true);
	};

	const exportCanvas = async (mode: CanvasDiagramMode) => {
		const propose = can.propose;
		if (!propose?.exportCanvasBoard) return;
		setAuditBanner("");
		const res = await action.run((ctx) => propose.exportCanvasBoard!({ mode }, ctx));
		if (res.kind === "done") {
			setAuditBanner(`Canvas ボード「${res.value.title}」（${res.value.itemCount}要素）を作成しました。`);
			side?.open(res.value.boardId as ThingId);
		}
	};

	const triggerAudit = async () => {
		const audit = can.audit;
		if (!audit) return;
		setAuditBanner("");
		const result = await action.run((ctx) => audit.requestAudit({ focus, note: auditNote.trim() || undefined }, ctx));
		if (result.kind === "done") {
			setAuditBanner(
				"セッションのエージェントへヌケモレ監査を依頼しました。チャット欄で進行と質問カードを確認してください。",
			);
			setAuditNote("");
		}
	};

	const registerGapAsFinding = async (gap: CoverageGap) => {
		const review = can.review;
		if (!review) return;
		const result = await action.run((ctx) =>
			review.reportFindings(
				{
					findings: [
						{
							perspective: gap.perspective,
							severity: gap.severity,
							title: gap.title,
							detail: gap.detail,
							missingFlowOrUseCase: gap.missingFlowOrUseCase,
							targetKeys: gap.targetKeys,
						},
					],
				},
				ctx,
			),
		);
		if (result.kind === "done") {
			setAuditBanner(`静的ギャップ「${gap.title}」を指摘一覧へ登録しました。`);
		}
	};

	const updateFinding = async (findingId: string, status: FindingStatus) => {
		const review = can.review;
		if (!review) return;
		await action.run((ctx) => review.updateFindingStatus({ findingId, status }, ctx));
	};

	const openDecisionFromFinding = (finding: SpecFindingItem) => {
		setDraft({
			...EMPTY_DRAFT,
			perspective: finding.perspective,
			topic: finding.title,
			question: finding.missingFlowOrUseCase || finding.detail,
			optionALabel: "仕様へ追加する",
			optionAProsCons: "ヌケモレを解消できる（工数増あり）",
			optionBLabel: "スコープ外（対象外）とする",
			optionBProsCons: "現行スコープを維持できる（運用で補完が必要）",
			recommended: "a",
			targetKeys: finding.targetKeys.join(", "),
			relatedFindingIds: [finding.id],
		});
		setShowNewDecision(true);
	};

	const submitNewDecision = async () => {
		const propose = can.propose;
		if (!propose) return;
		const targetKeys = draft.targetKeys
			.split(",")
			.map((part) => part.trim())
			.filter(Boolean);
		const result = await action.run((ctx) =>
			propose.proposeDecision(
				{
					perspective: draft.perspective,
					topic: draft.topic.trim(),
					question: draft.question.trim(),
					options: [
						{ id: "a", label: draft.optionALabel.trim(), prosCons: draft.optionAProsCons.trim() },
						{ id: "b", label: draft.optionBLabel.trim(), prosCons: draft.optionBProsCons.trim() },
					],
					recommendedOptionId: draft.recommended || null,
					targetKeys: targetKeys.length > 0 ? targetKeys : ["spec:root"],
					sourceRef: draft.sourceRef.trim() || undefined,
					relatedFindingIds: draft.relatedFindingIds,
				},
				ctx,
			),
		);
		if (result.kind === "done") {
			setShowNewDecision(false);
			setDraft(EMPTY_DRAFT);
			setAuditBanner("決定論点を台帳へ追加しました。選択肢を確認して確定してください。");
		}
	};

	return (
		<div className="spec-audit-page">
			<section className="spec-audit-launcher" aria-label="AIヌケモレ監査の実行">
				<div className="spec-audit-launcher-head">
					<div>
						<h1>ヌケモレ監査・決定台帳</h1>
						<p className="spec-muted">
							例外・エッジケース／ユーザ視点／業務・運用視点／法的・権限視点で欠落している業務・ユースケースを検出し、合意事項を構造化して蓄積します。
						</p>
					</div>
					<div className="spec-audit-counts">
						<span className="spec-status">未対応の指摘 {openFindingsCount}件</span>
						<span className="spec-status">未決論点 {openDecisionsCount}件</span>
						<span className="spec-status spec-status--approved">決定済み {decidedCount}件</span>
					</div>
				</div>

				<div className="spec-audit-controls">
					<label className="spec-field">
						<span>監査の観点</span>
						<select value={focus} onChange={(event) => setFocus(event.currentTarget.value as AuditFocus)}>
							{focusOptions.map((item) => (
								<option key={item.value} value={item.value}>
									{item.label}
								</option>
							))}
						</select>
					</label>
					<label className="spec-field spec-audit-note-field">
						<span>懸念・前提の補足（任意）</span>
						<input
							className="spec-input"
							value={auditNote}
							placeholder="例: 返金処理や個人情報削除、外部API障害時の運用を重点的に確認したい"
							onChange={(event) => setAuditNote(event.currentTarget.value)}
						/>
					</label>
					<Button disabled={!can.audit || action.pending || !doc.yaml} onClick={() => void triggerAudit()}>
						AI でヌケモレ監査を実行
					</Button>
				</div>
				{!can.audit && <p className="spec-muted">監査の起動は参加者以上の権限（人間専用）が必要です。</p>}
				{auditBanner && <p className="spec-message">{auditBanner}</p>}
			</section>

			{coverage && (
				<section className="spec-coverage-section" aria-label="静的カバレッジ診断">
					<div className="spec-coverage-cards">
						<div className="spec-coverage-card">
							<small>業務ステップ → UC紐付</small>
							<strong>
								{coverage.metrics.flowStepsLinkedToUseCase} / {coverage.metrics.flowStepsTotal}
							</strong>
						</div>
						<div className="spec-coverage-card">
							<small>UC 例外分岐カバー</small>
							<strong>
								{coverage.metrics.useCasesWithExceptionBranch} / {coverage.metrics.useCasesTotal}
							</strong>
						</div>
						<div className="spec-coverage-card">
							<small>画面の状態遷移定義</small>
							<strong>
								{coverage.metrics.screensWithStateFlow} / {coverage.metrics.screensTotal}
							</strong>
						</div>
						<div className="spec-coverage-card">
							<small>行き止まり・孤立画面</small>
							<strong>{coverage.metrics.deadEndScreenIds.length}</strong>
						</div>
						<div className="spec-coverage-card">
							<small>静的ギャップ候補</small>
							<strong>{coverage.gaps.length}</strong>
						</div>
					</div>

					{coverage.domainSignals.length > 0 && (
						<div className="spec-domain-signals">
							<strong>検出されたドメイン／法的シグナル:</strong>
							{coverage.domainSignals.map((sig) => (
								<span key={sig.kind} className="spec-signal-chip">
									{sig.label} ({sig.matchedTerms.slice(0, 3).join("・")})
								</span>
							))}
						</div>
					)}

					{coverage.gaps.length > 0 && (
						<details className="spec-disclosure">
							<summary>静的カバレッジで検出された抜け・漏れ候補（{coverage.gaps.length}件）</summary>
							<ul className="spec-gap-list">
								{coverage.gaps.map((gap) => (
									<li key={`${gap.code}-${gap.targetKeys.join("|")}`} className="spec-gap-row">
										<div>
											<div className="spec-badge-row">
												<span className={`spec-severity spec-severity--${gap.severity}`}>
													{severityLabels[gap.severity]}
												</span>
												<span className="spec-status">{perspectiveLabels[gap.perspective]}</span>
												<strong>{gap.title}</strong>
											</div>
											<p className="spec-muted">{gap.missingFlowOrUseCase}</p>
										</div>
										{can.review && (
											<Button
												variant="outline"
												size="sm"
												disabled={action.pending}
												onClick={() => void registerGapAsFinding(gap)}
											>
												指摘に登録
											</Button>
										)}
									</li>
								))}
							</ul>
						</details>
					)}
				</section>
			)}

			<div className="spec-perspective-pills" role="tablist" aria-label="観点フィルター">
				{(
					["all", "exception_edge", "user_journey", "business_ops", "legal_compliance", "consistency"] as const
				).map((value) => (
					<button
						key={value}
						type="button"
						className={`spec-mode-tab ${perspectiveFilter === value ? "is-active" : ""}`}
						onClick={() => setPerspectiveFilter(value)}
					>
						{value === "all" ? "すべての観点" : perspectiveLabels[value]}
					</button>
				))}
			</div>

			<div className="spec-audit-grid">
				<section className="spec-audit-column" aria-label="ヌケモレ指摘一覧">
					<div className="spec-section-heading">
						<h2>ヌケモレ指摘（Findings）</h2>
						<select
							aria-label="指摘の状態フィルター"
							value={findingStatusFilter}
							onChange={(event) => setFindingStatusFilter(event.currentTarget.value as "all" | FindingStatus)}
						>
							<option value="open">未対応</option>
							<option value="addressed">対応済み</option>
							<option value="dismissed">対象外</option>
							<option value="all">すべて</option>
						</select>
					</div>

					{filteredFindings.length === 0 ? (
						<p className="spec-empty">該当する指摘はありません。</p>
					) : (
						<ul className="spec-card-list">
							{filteredFindings.map((finding) => (
								<li key={finding.id} className="spec-finding-card">
									<div className="spec-badge-row">
										<span className={`spec-severity spec-severity--${finding.severity}`}>
											{severityLabels[finding.severity]}
										</span>
										<span className="spec-status">{perspectiveLabels[finding.perspective]}</span>
										<span className="spec-status">{findingStatusLabels[finding.status]}</span>
									</div>
									<h3>{finding.title}</h3>
									<p>{finding.detail}</p>
									{finding.missingFlowOrUseCase && (
										<div className="spec-missing-uc">
											<small>補うべき業務・UC案</small>
											<p>{finding.missingFlowOrUseCase}</p>
										</div>
									)}
									<div className="spec-meta-line">
										<code>{finding.targetKeys.join(", ")}</code>
										{finding.resolutionNote && <span>対応メモ: {finding.resolutionNote}</span>}
									</div>
									<div className="spec-proposal-actions">
										{can.propose && finding.status === "open" && (
											<Button variant="outline" size="sm" onClick={() => openDecisionFromFinding(finding)}>
												決定台帳の論点にする
											</Button>
										)}
										{can.review && finding.status === "open" && (
											<>
												<Button
													variant="ghost"
													size="sm"
													disabled={action.pending}
													onClick={() => void updateFinding(finding.id, "addressed")}
												>
													対応済み
												</Button>
												<Button
													variant="ghost"
													size="sm"
													disabled={action.pending}
													onClick={() => void updateFinding(finding.id, "dismissed")}
												>
													対象外
												</Button>
											</>
										)}
										{can.review && finding.status !== "open" && (
											<Button
												variant="ghost"
												size="sm"
												disabled={action.pending}
												onClick={() => void updateFinding(finding.id, "open")}
											>
												再オープン
											</Button>
										)}
									</div>
								</li>
							))}
						</ul>
					)}
				</section>

				<section className="spec-audit-column" aria-label="決定事項台帳">
					<div className="spec-section-heading">
						<h2>決定事項台帳（Decision Log）</h2>
						<div className="spec-proposal-actions">
							<select
								aria-label="決定事項の状態フィルター"
								value={decisionStatusFilter}
								onChange={(event) =>
									setDecisionStatusFilter(event.currentTarget.value as "all" | DecisionStatus)
								}
							>
								<option value="all">すべて</option>
								<option value="open">未決（要判断）</option>
								<option value="decided">決定済み</option>
								<option value="superseded">見直し済み</option>
							</select>
							{can.propose && (
								<Button
									variant="outline"
									size="sm"
									onClick={() => {
										setDraft(EMPTY_DRAFT);
										setShowNewDecision((open) => !open);
									}}
								>
									{showNewDecision ? "閉じる" : "＋ 論点を追加"}
								</Button>
							)}
						</div>
					</div>

					{showNewDecision && can.propose && (
						<form
							className="spec-decision-card spec-decision-form"
							onSubmit={(event) => {
								event.preventDefault();
								void submitNewDecision();
							}}
						>
							<h3>新規の決定論点</h3>
							<label className="spec-field">
								<span>観点</span>
								<select
									value={draft.perspective}
									onChange={(event) =>
										setDraft((prev) => ({
											...prev,
											perspective: event.currentTarget.value as AuditPerspective,
										}))
									}
								>
									{(Object.keys(perspectiveLabels) as AuditPerspective[]).map((key) => (
										<option key={key} value={key}>
											{perspectiveLabels[key]}
										</option>
									))}
								</select>
							</label>
							<label className="spec-field">
								<span>論点名</span>
								<input
									className="spec-input"
									required
									value={draft.topic}
									placeholder="例: 注文キャンセル時の返金上限・自動処理範囲"
									onChange={(event) => setDraft((prev) => ({ ...prev, topic: event.currentTarget.value }))}
								/>
							</label>
							<label className="spec-field">
								<span>確認したい質問</span>
								<textarea
									required
									value={draft.question}
									onChange={(event) => setDraft((prev) => ({ ...prev, question: event.currentTarget.value }))}
								/>
							</label>
							<div className="spec-form-grid">
								<label className="spec-field">
									<span>案A</span>
									<input
										className="spec-input"
										required
										value={draft.optionALabel}
										placeholder="選択肢A"
										onChange={(event) =>
											setDraft((prev) => ({ ...prev, optionALabel: event.currentTarget.value }))
										}
									/>
								</label>
								<label className="spec-field">
									<span>案Aの利点・欠点</span>
									<input
										className="spec-input"
										required
										value={draft.optionAProsCons}
										placeholder="メリット／デメリット"
										onChange={(event) =>
											setDraft((prev) => ({ ...prev, optionAProsCons: event.currentTarget.value }))
										}
									/>
								</label>
								<label className="spec-field">
									<span>案B</span>
									<input
										className="spec-input"
										required
										value={draft.optionBLabel}
										placeholder="選択肢B"
										onChange={(event) =>
											setDraft((prev) => ({ ...prev, optionBLabel: event.currentTarget.value }))
										}
									/>
								</label>
								<label className="spec-field">
									<span>案Bの利点・欠点</span>
									<input
										className="spec-input"
										required
										value={draft.optionBProsCons}
										placeholder="メリット／デメリット"
										onChange={(event) =>
											setDraft((prev) => ({ ...prev, optionBProsCons: event.currentTarget.value }))
										}
									/>
								</label>
							</div>
							<div className="spec-form-grid">
								<label className="spec-field">
									<span>推奨案</span>
									<select
										value={draft.recommended}
										onChange={(event) =>
											setDraft((prev) => ({
												...prev,
												recommended: event.currentTarget.value as "a" | "b" | "",
											}))
										}
									>
										<option value="a">案Aを推奨</option>
										<option value="b">案Bを推奨</option>
										<option value="">推奨なし</option>
									</select>
								</label>
								<label className="spec-field">
									<span>対象キー（カンマ区切り）</span>
									<input
										className="spec-input"
										value={draft.targetKeys}
										onChange={(event) =>
											setDraft((prev) => ({ ...prev, targetKeys: event.currentTarget.value }))
										}
									/>
								</label>
							</div>
							<label className="spec-field">
								<span>出典・参照（任意）</span>
								<input
									className="spec-input"
									value={draft.sourceRef}
									placeholder="例: session-1 / 法的確認MTGメモ"
									onChange={(event) => setDraft((prev) => ({ ...prev, sourceRef: event.currentTarget.value }))}
								/>
							</label>
							<div className="spec-proposal-actions">
								<Button type="submit" size="sm" disabled={action.pending}>
									台帳へ登録
								</Button>
								<Button type="button" variant="ghost" size="sm" onClick={() => setShowNewDecision(false)}>
									キャンセル
								</Button>
							</div>
						</form>
					)}

					{filteredDecisions.length === 0 ? (
						<p className="spec-empty">該当する決定論点はありません。</p>
					) : (
						<ul className="spec-card-list">
							{filteredDecisions.map((decision) => (
								<DecisionCard
									key={decision.id}
									decision={decision}
									canEdit={Boolean(can.edit)}
									edit={can.edit}
									exportCanvasBoard={can.propose?.exportCanvasBoard}
									onCanvasNotice={(text) => setAuditBanner(text)}
									action={action}
								/>
							))}
						</ul>
					)}
				</section>
			</div>

			<div className="spec-audit-tool-strip">
				<section className="spec-audit-launcher" aria-label="会話履歴からの決定マイニング">
					<div>
						<h2>会話履歴・過去セッションからの決定マイニング</h2>
						<p className="spec-muted">
							コンパクション前の会話や別セッションを検索し、仕様・決定台帳に未反映の合意や矛盾を抽出します（pi.context
							/ pi.search）。
						</p>
					</div>
					<div className="spec-form-grid">
						<label className="spec-field">
							<span>検索キーワード</span>
							<input
								className="spec-input"
								value={searchQuery}
								placeholder="例: 返金 / 個人情報 / タイムアウト"
								onChange={(event) => setSearchQuery(event.currentTarget.value)}
							/>
						</label>
						<label className="spec-field">
							<span>マイニング補足（任意）</span>
							<input
								className="spec-input"
								value={miningNote}
								placeholder="例: 却下理由や前提条件も拾いたい"
								onChange={(event) => setMiningNote(event.currentTarget.value)}
							/>
						</label>
					</div>
					<div className="spec-proposal-actions">
						<Button
							variant="outline"
							size="sm"
							disabled={!can.read || action.pending}
							onClick={() => void runCrossSessionSearch()}
						>
							過去セッション横断検索
						</Button>
						<Button size="sm" disabled={!can.audit || action.pending} onClick={() => void triggerContextMining()}>
							会話履歴から決定・前提を抽出
						</Button>
					</div>
					{suggestedQueries.length > 0 && (
						<div className="spec-domain-signals">
							<strong>推奨検索語:</strong>
							{suggestedQueries.map((term) => (
								<button
									key={term}
									type="button"
									className="spec-signal-chip spec-chip-btn"
									onClick={() => void runCrossSessionSearch(term)}
								>
									{term}
								</button>
							))}
						</div>
					)}
					{searchResult && (
						<div className="spec-search-results">
							<p className="spec-muted">
								「{searchResult.query}」の検索結果: {searchResult.hits.length}件
								{!searchResult.available ? "（検索サービス未接続）" : ""}
							</p>
							{searchResult.hits.length > 0 && (
								<ul className="spec-card-list">
									{searchResult.hits.map((hit) => (
										<li key={`${hit.session}-${hit.entry}`} className="spec-finding-card">
											<div className="spec-badge-row">
												<span className="spec-status">{hit.sessionTitle || hit.session.slice(0, 8)}</span>
												<span className="spec-status">{hit.role === "user" ? "ユーザー" : "AI"}</span>
												<span className="spec-muted">
													{formatDate(new Date(hit.messageAt).toISOString())}
												</span>
											</div>
											<p className="spec-hit-snippet">{hit.snippet}</p>
											<div className="spec-meta-line">
												<code>
													session/{hit.session}/entry-{hit.entry}
												</code>
												{can.propose && (
													<Button variant="outline" size="sm" onClick={() => openDecisionFromHit(hit)}>
														この会話から決定論点を起票
													</Button>
												)}
											</div>
										</li>
									))}
								</ul>
							)}
						</div>
					)}
				</section>

				<section className="spec-audit-launcher" aria-label="Canvas 俯瞰・選択肢比較ボード">
					<div>
						<h2>Canvas 俯瞰・選択肢比較ボード（pi.canvas）</h2>
						<p className="spec-muted">
							画面遷移・未対応指摘や決定論点の選択肢A/Bトレードオフを共有 Canvas に展開し、コメント後に「Send to
							agent」で仕様案へ反映できます。
						</p>
					</div>
					<div className="spec-proposal-actions">
						<Button
							size="sm"
							disabled={!can.propose?.exportCanvasBoard || action.pending}
							onClick={() => void exportCanvas("overview")}
						>
							仕様俯瞰・ギャップマップを Canvas に生成
						</Button>
						<Button
							variant="outline"
							size="sm"
							disabled={!can.propose?.exportCanvasBoard || action.pending}
							onClick={() => void exportCanvas("decisions")}
						>
							決定論点の選択肢比較を Canvas に生成
						</Button>
					</div>
					{canvasBoards.length === 0 ? (
						<p className="spec-muted">まだ Canvas ボードは生成されていません。</p>
					) : (
						<ul className="spec-gap-list">
							{canvasBoards.map((board) => (
								<li key={board.boardId} className="spec-gap-row">
									<div>
										<div className="spec-badge-row">
											<span className="spec-status">
												{board.mode === "overview" ? "俯瞰マップ" : "決定比較"}
											</span>
											<strong>{board.title}</strong>
											<span className="spec-muted">{board.itemCount} 要素</span>
										</div>
										<div className="spec-meta-line">
											<span>作成: {formatDate(board.createdAt)}</span>
											<code>{board.boardId.slice(0, 8)}</code>
										</div>
									</div>
									{side && (
										<Button variant="outline" size="sm" onClick={() => side.open(board.boardId as ThingId)}>
											横にボードを開く
										</Button>
									)}
								</li>
							))}
						</ul>
					)}
				</section>
			</div>
		</div>
	);
}

function DecisionCard({
	decision,
	canEdit,
	edit,
	exportCanvasBoard,
	onCanvasNotice,
	action,
}: {
	decision: SpecDecisionItem;
	canEdit: boolean;
	edit: AuditCan["edit"];
	exportCanvasBoard?: NonNullable<AuditCan["propose"]>["exportCanvasBoard"];
	onCanvasNotice: (text: string) => void;
	action: ReturnType<typeof useAction>;
}) {
	const side = useSessionSide();
	const initialOption = decision.chosenOptionId ?? decision.recommendedOptionId ?? decision.options[0]?.id ?? "";
	const [chosenOptionId, setChosenOptionId] = useState(initialOption);
	const [summary, setSummary] = useState(
		decision.decisionSummary || decision.options.find((opt) => opt.id === initialOption)?.label || "",
	);
	const [rationale, setRationale] = useState(decision.rationale || "");
	const [resolveLinked, setResolveLinked] = useState(true);

	const confirmDecision = async (status: "decided" | "superseded") => {
		if (!edit) return;
		await action.run((ctx) =>
			edit.decideTopic(
				{
					decisionId: decision.id,
					status,
					chosenOptionId: chosenOptionId || null,
					decisionSummary:
						summary.trim() || decision.options.find((o) => o.id === chosenOptionId)?.label || decision.topic,
					rationale: rationale.trim() || "台帳上で合意",
					resolveRelatedFindings: status === "decided" ? resolveLinked : false,
				},
				ctx,
			),
		);
	};

	return (
		<li className="spec-decision-card">
			<div className="spec-badge-row">
				<span className={`spec-status ${decision.status === "decided" ? "spec-status--approved" : ""}`}>
					{decisionStatusLabels[decision.status]}
				</span>
				<span className="spec-status">{perspectiveLabels[decision.perspective]}</span>
			</div>
			<h3>{decision.topic}</h3>
			<p>{decision.question}</p>

			<ul className="spec-option-list">
				{decision.options.map((opt) => {
					const isRec = decision.recommendedOptionId === opt.id;
					const isChosen = decision.chosenOptionId === opt.id;
					return (
						<li key={opt.id} className={`spec-option-row ${isChosen ? "is-chosen" : ""}`}>
							<div className="spec-badge-row">
								<strong>{opt.label}</strong>
								{isRec && <span className="spec-status">AI推奨</span>}
								{isChosen && <span className="spec-status spec-status--approved">採択</span>}
							</div>
							<small>{opt.prosCons}</small>
						</li>
					);
				})}
			</ul>

			{decision.status === "open" && canEdit && (
				<div className="spec-decision-resolve">
					<label className="spec-field">
						<span>採択する選択肢</span>
						<select
							value={chosenOptionId}
							onChange={(event) => {
								const nextId = event.currentTarget.value;
								setChosenOptionId(nextId);
								const found = decision.options.find((opt) => opt.id === nextId);
								if (found) setSummary(found.label);
							}}
						>
							{decision.options.map((opt) => (
								<option key={opt.id} value={opt.id}>
									{opt.label}
								</option>
							))}
						</select>
					</label>
					<label className="spec-field">
						<span>決定内容の要約</span>
						<input
							className="spec-input"
							value={summary}
							onChange={(event) => setSummary(event.currentTarget.value)}
						/>
					</label>
					<label className="spec-field">
						<span>判断理由（Rationale）</span>
						<textarea
							value={rationale}
							placeholder="なぜこの案を採り、他案を見送ったか"
							onChange={(event) => setRationale(event.currentTarget.value)}
						/>
					</label>
					{decision.relatedFindingIds.length > 0 && (
						<label className="spec-checkbox-row">
							<input
								type="checkbox"
								checked={resolveLinked}
								onChange={(event) => setResolveLinked(event.currentTarget.checked)}
							/>
							<span>関連する未対応指摘（{decision.relatedFindingIds.length}件）を対応済みにする</span>
						</label>
					)}
					<div className="spec-proposal-actions">
						<Button size="sm" disabled={action.pending} onClick={() => void confirmDecision("decided")}>
							決定事項として確定
						</Button>
					</div>
				</div>
			)}

			{decision.status !== "open" && (
				<div className="spec-decision-summary">
					<p>
						<strong>決定:</strong> {decision.decisionSummary}
					</p>
					<p>
						<strong>理由:</strong> {decision.rationale}
					</p>
					<div className="spec-meta-line">
						<span>決定者: {decision.decidedBy ?? "—"}</span>
						<span>日時: {formatDate(decision.decidedAt)}</span>
					</div>
					{canEdit && decision.status === "decided" && (
						<div className="spec-proposal-actions">
							<Button
								variant="ghost"
								size="sm"
								disabled={action.pending}
								onClick={() => void confirmDecision("superseded")}
							>
								見直し済み（Superseded）にする
							</Button>
						</div>
					)}
				</div>
			)}

			<div className="spec-meta-line">
				<code>{decision.targetKeys.join(", ")}</code>
				{decision.sourceRef && <span>出典: {decision.sourceRef}</span>}
				{exportCanvasBoard && (
					<Button
						variant="outline"
						size="sm"
						disabled={action.pending}
						onClick={async () => {
							const res = await action.run((ctx) =>
								exportCanvasBoard({ mode: "decisions", decisionId: decision.id }, ctx),
							);
							if (res.kind === "done") {
								onCanvasNotice(`決定比較ボード「${res.value.title}」を Canvas に生成しました。`);
								side?.open(res.value.boardId as ThingId);
							}
						}}
					>
						Canvas で選択肢を比較
					</Button>
				)}
			</div>
		</li>
	);
}
