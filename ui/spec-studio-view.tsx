// Unified Pi Roam ThingView for UI Spec Studio (`studio.ui-spec.spec`).
// Combines three tabs inside one persistent view:
// - Editor (`editor`): 5-stage structured builder, direct YAML editing/import, generated lists, validation, whole-doc review.
// - AI Proposals (`~proposals[/<id>]`): stable-ID diff preview, cited sources, assumptions/questions, human-only approve/reject.
// - Version Reviews (`~reviews[/<id>]`): immutable saved versions, diff comparison, version-bound element feedback.

import { ErrorLine, type ThingViewProps, useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import { parse, stringify } from "yaml";
import type {
	ProposalDetail,
	SpecDocState,
	SpecKind,
	SpecProposalSummary,
	SpecVersionSummary,
	TargetChangeSummaryItem,
	VersionDetail,
} from "../contract.ts";
import { generateSpecLists } from "../shared/spec-lists.ts";
import {
	type DomainSection,
	formatZodIssues,
	SpecSchema,
	type SpecStage,
	stageLabels,
	stages,
	type UiSpec,
} from "../shared/spec-schema.ts";
import { parseSpecYaml } from "../shared/spec-utils.ts";
import { specTargets } from "../shared/spec-versions.ts";
import { GeneratedLists } from "./generated-lists.tsx";
import { Button, Input } from "./primitives.tsx";
import { AuditAndDecisionsTab } from "./spec-audit-tab.tsx";
import { Note, SourceEditor } from "./spec-editor-ui.tsx";
import type { SpecRouteState, SpecTab } from "./spec-route.ts";
import { StageContent, sectionValue } from "./stage-content.tsx";

export const SPEC_VIEW_READ = ["doc", "versions", "proposals", "findings", "decisions", "canvasBoards"] as const;

const statusLabels: Record<string, string> = {
	draft: "下書き",
	approved: "承認済み",
	changes_requested: "修正依頼",
};

const proposalStatusLabels: Record<string, string> = {
	proposed: "提案中",
	approved: "適用済み",
	rejected: "却下",
};

const changeLabels: Record<string, string> = {
	added: "追加",
	removed: "削除",
	changed: "変更",
};

const elementDecisionLabels: Record<string, string> = {
	approved: "要素を承認",
	changes_requested: "修正依頼",
	comment: "コメント",
};

const formatDate = (value: string) => {
	if (!value) return "—";
	const parsed = new Date(value);
	if (Number.isNaN(parsed.getTime())) return value;
	return new Intl.DateTimeFormat("ja-JP", { dateStyle: "short", timeStyle: "short" }).format(parsed);
};

export function SpecStudioScreen({
	held,
	route,
}: ThingViewProps<typeof SpecKind, typeof SPEC_VIEW_READ, SpecRouteState>) {
	const { doc, versions, proposals, findings, decisions, canvasBoards } = held.data;
	const action = useAction(held);
	const canEdit = held.can.edit !== undefined;
	const canReview = held.can.review !== undefined;
	const activeTab: SpecTab = route.value.tab;
	const pendingProposalsCount = proposals.filter((p) => p.status === "proposed").length;
	const openAuditCount =
		findings.filter((f) => f.status === "open").length + decisions.filter((d) => d.status === "open").length;

	const goTab = (tab: SpecTab, itemId?: string) => {
		route.go(itemId ? { tab, itemId } : { tab });
	};

	return (
		<div className="spec-studio" lang="ja">
			<header className="spec-studio-header">
				<span className="spec-brand">UI仕様スタジオ</span>
				<nav className="spec-mode-tabs" aria-label="表示モード">
					<button
						type="button"
						className={`spec-mode-tab ${activeTab === "editor" ? "is-active" : ""}`}
						onClick={() => goTab("editor")}
					>
						仕様の編集
					</button>
					<button
						type="button"
						className={`spec-mode-tab ${activeTab === "audit" ? "is-active" : ""}`}
						onClick={() => goTab("audit")}
					>
						ヌケモレ・決定台帳{openAuditCount > 0 ? ` (${openAuditCount})` : ""}
					</button>
					<button
						type="button"
						className={`spec-mode-tab ${activeTab === "proposals" ? "is-active" : ""}`}
						onClick={() => goTab("proposals")}
					>
						AI 仕様案{pendingProposalsCount > 0 ? ` (${pendingProposalsCount})` : ""}
					</button>
					<button
						type="button"
						className={`spec-mode-tab ${activeTab === "reviews" ? "is-active" : ""}`}
						onClick={() => goTab("reviews")}
					>
						版別レビュー
					</button>
				</nav>
				{!canEdit && <span className="spec-save-state">閲覧モード</span>}
			</header>
			<ErrorLine text={action.error} />
			{activeTab === "editor" && (
				<EditorTab
					doc={doc}
					held={held}
					action={action}
					canEdit={canEdit}
					canReview={canReview}
					openVersion={(versionId) => goTab("reviews", versionId)}
					openProposals={() => goTab("proposals")}
					openAudit={() => goTab("audit")}
				/>
			)}
			{activeTab === "audit" && (
				<AuditAndDecisionsTab
					doc={doc}
					findings={findings}
					decisions={decisions}
					canvasBoards={canvasBoards}
					can={{
						read: held.can.read,
						audit: held.can.audit,
						review: held.can.review,
						propose: held.can.propose,
						edit: held.can.edit,
					}}
					action={action}
				/>
			)}
			{activeTab === "proposals" && (
				<ProposalsTab
					proposals={proposals}
					selectedProposalId={route.value.itemId}
					selectProposal={(id) => route.replace({ tab: "proposals", itemId: id })}
					held={held}
					action={action}
					canEdit={canEdit}
				/>
			)}
			{activeTab === "reviews" && (
				<ReviewsTab
					versions={versions}
					currentVersionId={doc.currentVersionId}
					selectedVersionId={route.value.itemId}
					selectVersion={(id) => route.replace({ tab: "reviews", itemId: id })}
					held={held}
					action={action}
					canReview={canReview}
				/>
			)}
		</div>
	);
}

type SpecHeld = ThingViewProps<typeof SpecKind, typeof SPEC_VIEW_READ, SpecRouteState>["held"];
type SpecAction = ReturnType<typeof useAction>;

function EditorTab({
	doc,
	held,
	action,
	canEdit,
	canReview,
	openVersion,
	openProposals,
	openAudit,
}: {
	doc: SpecDocState;
	held: SpecHeld;
	action: SpecAction;
	canEdit: boolean;
	canReview: boolean;
	openVersion: (versionId: string) => void;
	openProposals: () => void;
	openAudit: () => void;
}) {
	const [stage, setStage] = useState<SpecStage>("domain");
	const [domainSection, setDomainSection] = useState<DomainSection>("entities");
	const [selectedId, setSelectedId] = useState("");
	const [mode, setMode] = useState<"builder" | "yaml" | "lists">("builder");
	const [yaml, setYaml] = useState(doc.yaml);
	const [base, setBase] = useState({ yaml: doc.yaml, updatedAt: doc.updatedAt });
	const [builderDraft, setBuilderDraft] = useState<{ yaml: string; spec: UiSpec } | null>(null);
	const [sectionDraft, setSectionDraft] = useState<{ stage: SpecStage; yaml: string } | null>(null);
	const [sectionError, setSectionError] = useState("");
	const [comment, setComment] = useState("");
	const [message, setMessage] = useState("");

	const dirty = yaml !== base.yaml;
	const hasUnapplied = sectionDraft !== null;

	useEffect(() => {
		if (!dirty && !hasUnapplied && doc.updatedAt !== base.updatedAt) {
			setYaml(doc.yaml);
			setBase({ yaml: doc.yaml, updatedAt: doc.updatedAt });
			setBuilderDraft(null);
		}
	}, [doc.yaml, doc.updatedAt, base.updatedAt, dirty, hasUnapplied]);

	const parsed = useMemo(() => parseSpecYaml(yaml), [yaml]);
	const spec = parsed.spec ?? (builderDraft?.yaml === yaml ? builderDraft.spec : undefined);
	const savedParsed = useMemo(() => parseSpecYaml(doc.yaml), [doc.yaml]);
	const generatedLists = useMemo(() => {
		if (!savedParsed.spec || savedParsed.issues.length > 0) return null;
		return { ...generateSpecLists(savedParsed.spec), updatedAt: doc.updatedAt };
	}, [savedParsed, doc.updatedAt]);

	useEffect(() => {
		if (!spec || sectionDraft !== null) return;
		const items =
			stage === "domain"
				? domainSection === "entities"
					? spec.domain.entities
					: domainSection === "relations"
						? spec.domain.relations
						: domainSection === "terms"
							? spec.domain.terms
							: []
				: stage === "flows"
					? spec.flows
					: stage === "useCases"
						? spec.useCases
						: spec.screens;
		const nextId = items?.find((item) => item.id === selectedId)?.id ?? items?.[0]?.id ?? "";
		if (nextId !== selectedId) setSelectedId(nextId);
	}, [spec, stage, domainSection, selectedId, sectionDraft]);

	const updateSpec = (next: UiSpec) => {
		if (!canEdit) return;
		const nextYaml = stringify(next);
		setBuilderDraft({ yaml: nextYaml, spec: next });
		setYaml(nextYaml);
		setMessage("");
	};

	const discard = () => {
		setYaml(doc.yaml);
		setBase({ yaml: doc.yaml, updatedAt: doc.updatedAt });
		setBuilderDraft(null);
		setSectionDraft(null);
		setMessage("保存済みの仕様を読み込みました。");
	};

	async function importYaml(file: File) {
		if (!canEdit) return;
		if (file.size > 500_000) {
			setMessage("YAMLファイルは500KB以下にしてください。");
			return;
		}
		try {
			const content = await file.text();
			setBuilderDraft(null);
			setYaml(content);
			setMode("yaml");
			setMessage("YAMLを読み込みました。内容を確認して保存してください。");
		} catch {
			setMessage("ファイルを読み込めませんでした。");
		}
	}

	async function saveSpec() {
		const edit = held.can.edit;
		if (!edit) return;
		setMessage("保存中…");
		await action.run(async (ctx) => {
			const saved = await edit.updateYaml({ yaml, expectedUpdatedAt: base.updatedAt }, ctx);
			setBase({ yaml: saved.yaml, updatedAt: saved.updatedAt });
			setMessage(parsed.issues.length ? "下書きを保存しました。検証エラーがあります。" : "保存しました。");
		});
	}

	async function migrateSpec() {
		const edit = held.can.edit;
		if (!edit) return;
		setMessage("2.1 に移行中…");
		await action.run(async (ctx) => {
			const saved = await edit.migrateTo21({ expectedUpdatedAt: base.updatedAt }, ctx);
			setYaml(saved.yaml);
			setBase({ yaml: saved.yaml, updatedAt: saved.updatedAt });
			setBuilderDraft(null);
			setMessage("2.1 に移行しました。旧版のレビュー履歴とハッシュは保持されています。");
		});
	}

	async function decideReview(status: "approved" | "changes_requested") {
		const review = held.can.review;
		if (!review) return;
		setMessage("レビューを記録中…");
		await action.run(async (ctx) => {
			const saved = await review.reviewSpec(
				{ status, comment: comment || undefined, stage, expectedUpdatedAt: base.updatedAt },
				ctx,
			);
			setBase({ yaml: saved.yaml, updatedAt: saved.updatedAt });
			setComment("");
			setMessage(status === "approved" ? "仕様を承認しました。" : "修正依頼を記録しました。");
		});
	}

	function applySection() {
		if (!spec || sectionDraft === null) return;
		try {
			const next = SpecSchema.safeParse({
				...spec,
				[sectionDraft.stage === "actions" ? "screens" : sectionDraft.stage]: parse(sectionDraft.yaml),
			});
			if (!next.success) {
				setSectionError(
					formatZodIssues(next.error)
						.map((i) => `${i.path}: ${i.message}`)
						.join("\n"),
				);
				return;
			}
			updateSpec(next.data);
			setSectionDraft(null);
			setSectionError("");
		} catch {
			setSectionError("YAMLの構文を確認してください。");
		}
	}

	const reviewStatus = dirty ? "draft" : doc.reviewStatus;
	const remoteChanged = (dirty || hasUnapplied) && doc.updatedAt !== base.updatedAt;
	const counts: Record<SpecStage, number> = {
		domain:
			spec === undefined
				? 0
				: spec.domain.entities.length +
					spec.domain.terms.length +
					spec.domain.actors.length +
					spec.domain.relations.length +
					spec.domain.externalSystems.length,
		flows: spec?.flows.length ?? 0,
		useCases: spec?.useCases.length ?? 0,
		screens: spec?.screens.length ?? 0,
		actions: spec?.screens.reduce((n, s) => n + s.components.filter((c) => c.action).length, 0) ?? 0,
	};

	const yamlFileInput = canEdit ? (
		<label>
			YAMLファイルを選択（.yaml / .yml）
			<input
				type="file"
				accept=".yaml,.yml,text/yaml,application/yaml"
				onChange={(event) => {
					const file = event.currentTarget.files?.[0];
					if (file) void importYaml(file);
					event.currentTarget.value = "";
				}}
			/>
		</label>
	) : null;

	return (
		<div className="spec-workspace">
			<nav className="spec-stage-nav" aria-label="仕様の検討段階">
				<div className="spec-nav-label">検討の順序</div>
				{stages.map((value, i) => (
					<Button
						variant="ghost"
						key={value}
						className={`spec-stage-link ${stage === value ? "is-active" : ""}`}
						aria-current={stage === value ? "step" : undefined}
						disabled={hasUnapplied}
						onClick={() => {
							setStage(value);
							setSelectedId("");
						}}
					>
						<span className="spec-stage-index">{String(i + 1).padStart(2, "0")}</span>
						<span>
							{stageLabels[value]}
							<small>{counts[value] ? `${counts[value]}件` : "未定義"}</small>
						</span>
					</Button>
				))}
				<div className="spec-nav-footer">
					<span>仕様形式 {spec?.version ?? "—"}</span>
					<Button variant="outline" size="sm" disabled={hasUnapplied} onClick={openAudit}>
						AI ヌケモレ監査
					</Button>
					<Button
						variant="outline"
						size="sm"
						disabled={hasUnapplied}
						onClick={() => setMode(mode === "lists" ? "builder" : "lists")}
					>
						{mode === "lists" ? "編集に戻る" : "画面・項目一覧"}
					</Button>
					<Button
						variant="outline"
						size="sm"
						disabled={hasUnapplied}
						onClick={() => setMode(mode === "yaml" ? "builder" : "yaml")}
					>
						{mode === "yaml" ? "構造ビューに戻る" : "YAMLを直接編集"}
					</Button>
				</div>
			</nav>

			<section className="spec-center" aria-label="仕様の編集領域">
				<div className="spec-stage-toolbar">
					<h1>{mode === "yaml" ? "仕様YAML" : mode === "lists" ? "保存済み仕様の一覧" : stageLabels[stage]}</h1>
					<div className="spec-proposal-actions">
						<span className="spec-save-state">
							{dirty || hasUnapplied ? "未保存の変更" : base.updatedAt ? "保存済み" : "未作成"}
						</span>
						{mode === "builder" && spec && !hasUnapplied && canEdit && (
							<Button
								variant="outline"
								size="sm"
								onClick={() => {
									setSectionDraft({ stage, yaml: sectionValue(spec, stage) });
									setSectionError("");
								}}
							>
								この段階を編集
							</Button>
						)}
						{(dirty || hasUnapplied) && (
							<Button variant="ghost" size="sm" onClick={discard}>
								保存済みに戻す
							</Button>
						)}
						{canEdit && (
							<Button
								size="sm"
								disabled={action.pending || !yaml.trim() || hasUnapplied}
								onClick={() => void saveSpec()}
							>
								{action.pending ? "保存中…" : "仕様を保存"}
							</Button>
						)}
						{canEdit && spec?.version === "2.0" && (
							<Button
								variant="outline"
								size="sm"
								disabled={dirty || hasUnapplied || action.pending || parsed.issues.length > 0}
								onClick={() => void migrateSpec()}
							>
								2.1 に移行
							</Button>
						)}
					</div>
				</div>

				{(message || remoteChanged) && (
					<output className="spec-message">
						{remoteChanged
							? "別の編集が保存されています。下書きをコピーしてから、保存済みの仕様を読み直してください。"
							: message}
					</output>
				)}

				{!base.updatedAt && doc.yaml === "" && mode !== "yaml" ? (
					<div className="spec-empty">
						<p>仕様はまだありません。YAMLを読み込むか、AI 仕様案から開始できます。</p>
						{yamlFileInput}
						{canEdit && (
							<Button variant="outline" onClick={() => setMode("yaml")}>
								YAMLを直接入力
							</Button>
						)}
						<Button variant="outline" onClick={openProposals}>
							AI 仕様案を確認
						</Button>
					</div>
				) : mode === "lists" ? (
					generatedLists ? (
						<>
							<GeneratedLists lists={generatedLists} />
							{dirty && <p className="spec-muted">未保存の変更は一覧に反映されません。</p>}
						</>
					) : (
						<div className="spec-errors" role="alert">
							保存済みの仕様を検証できません。仕様を確認して保存してください。
						</div>
					)
				) : mode === "yaml" ? (
					<div>
						{!base.updatedAt && yamlFileInput}
						<SourceEditor
							value={yaml}
							onChange={(value) => {
								if (!canEdit) return;
								setBuilderDraft(null);
								setYaml(value);
							}}
						/>
					</div>
				) : hasUnapplied ? (
					<div className="spec-section-editor">
						<div className="spec-section-edit-actions">
							<span>{stageLabels[sectionDraft.stage]}のYAML</span>
							<Button
								variant="ghost"
								size="sm"
								onClick={() => {
									setSectionDraft(null);
									setSectionError("");
								}}
							>
								キャンセル
							</Button>
							<Button size="sm" onClick={applySection}>
								編集内容を反映
							</Button>
						</div>
						<SourceEditor
							value={sectionDraft.yaml}
							onChange={(value) => setSectionDraft({ ...sectionDraft, yaml: value })}
							label="段階のYAML"
						/>
						{sectionError && (
							<pre className="spec-errors" role="alert">
								{sectionError}
							</pre>
						)}
					</div>
				) : spec ? (
					<StageContent
						stage={stage}
						spec={spec}
						update={updateSpec}
						selectedId={selectedId}
						domainSection={domainSection}
						select={(id) => setSelectedId(id)}
						selectDomainSection={(section) => {
							setDomainSection(section);
							setSelectedId("");
						}}
						valid={parsed.issues.length === 0}
					/>
				) : (
					<div className="spec-empty">
						YAMLの形式を確認してください。
						<Button variant="outline" onClick={() => setMode("yaml")}>
							YAMLを編集
						</Button>
					</div>
				)}
			</section>

			<aside className="spec-inspector" aria-label="検証・レビュー・履歴">
				<Note value={spec?.notes} label="全体方針" />
				<section className="spec-inspector-section">
					<div className="spec-section-heading">
						<h2>検証</h2>
						<Button
							variant="ghost"
							size="sm"
							disabled={action.pending || !yaml}
							onClick={() => {
								setMessage("検証中…");
								void action.run(async (ctx) => {
									const read = held.can.read;
									if (!read) return;
									const result = await read.validateYaml({ yaml }, ctx);
									setMessage(
										result.valid
											? "参照と形式に問題はありません。"
											: `検証エラーが${result.issues.length}件あります。`,
									);
								});
							}}
						>
							再検証
						</Button>
					</div>
					{!yaml ? (
						<p className="spec-muted">未作成</p>
					) : parsed.issues.length > 0 ? (
						<div className="spec-validation-issues" role="alert">
							{parsed.issues.map((issue, idx) => (
								<div key={`${issue.path}:${idx}`}>
									<code>{issue.path}</code>
									<p>{issue.message}</p>
								</div>
							))}
						</div>
					) : (
						<p className="spec-valid">参照・形式に問題なし</p>
					)}
					<details className="spec-disclosure">
						<summary>検討段階の定義状況</summary>
						{stages.map((s) => (
							<div className="spec-coverage" key={s}>
								<span>{stageLabels[s]}</span>
								<span>{counts[s] ? "定義あり" : "未定義"}</span>
							</div>
						))}
					</details>
				</section>

				<section className="spec-inspector-section">
					<div className="spec-section-heading">
						<h2>レビュー</h2>
						<span className={`spec-status spec-status--${reviewStatus}`}>
							{statusLabels[reviewStatus] ?? reviewStatus}
						</span>
					</div>
					<p className="spec-review-focus">検討対象：{stageLabels[stage]}</p>
					{canReview ? (
						<>
							<label className="spec-field">
								<span>コメント</span>
								<textarea
									className="spec-comment"
									maxLength={2000}
									value={comment}
									onChange={(e) => setComment(e.target.value)}
									placeholder="判断理由・未決事項を記録"
								/>
							</label>
							<div className="spec-review-actions">
								<Button
									variant="outline"
									size="sm"
									disabled={
										action.pending || dirty || hasUnapplied || !base.updatedAt || parsed.issues.length > 0
									}
									onClick={() => void decideReview("changes_requested")}
								>
									修正を依頼
								</Button>
								<Button
									size="sm"
									disabled={
										action.pending || dirty || hasUnapplied || !base.updatedAt || parsed.issues.length > 0
									}
									onClick={() => void decideReview("approved")}
								>
									仕様を承認
								</Button>
							</div>
						</>
					) : (
						<p className="spec-muted">レビュー権限が必要です。</p>
					)}
					{(dirty || hasUnapplied) && <p className="spec-muted">変更を保存してからレビューできます。</p>}
				</section>

				<section className="spec-inspector-section spec-history">
					<h2>レビュー履歴</h2>
					{doc.reviewHistory.length > 0 ? (
						<ol>
							{[...doc.reviewHistory].reverse().map((entry) => (
								<li key={entry.id}>
									<div>
										<strong>{statusLabels[entry.status]}</strong>
										<time>{formatDate(entry.createdAt)}</time>
									</div>
									<span>{stageLabels[entry.stage]}</span>
									{entry.comment && <p>{entry.comment}</p>}
									{entry.versionId && (
										<Button variant="ghost" size="sm" onClick={() => openVersion(entry.versionId!)}>
											対象の保存版を見る
										</Button>
									)}
									<details>
										<summary>対象の仕様</summary>
										<code>{entry.documentHash}</code>
									</details>
								</li>
							))}
						</ol>
					) : (
						<p className="spec-muted">レビューはまだありません。</p>
					)}
				</section>

				{spec && canEdit && (
					<details className="spec-inspector-section spec-disclosure">
						<summary>仕様書の設定</summary>
						<div className="spec-field">
							<span>仕様名</span>
							<Input
								aria-label="仕様名"
								value={spec.title}
								onChange={(e) => updateSpec({ ...spec, title: e.target.value })}
							/>
						</div>
						<div className="spec-field">
							<span>全体の検討メモ</span>
							<textarea
								aria-label="全体の検討メモ"
								value={spec.notes ?? ""}
								onChange={(e) => updateSpec({ ...spec, notes: e.target.value })}
							/>
						</div>
					</details>
				)}
			</aside>
		</div>
	);
}

function ProposalsTab({
	proposals,
	selectedProposalId,
	selectProposal,
	held,
	action,
	canEdit,
}: {
	proposals: readonly SpecProposalSummary[];
	selectedProposalId?: string;
	selectProposal: (id: string) => void;
	held: SpecHeld;
	action: SpecAction;
	canEdit: boolean;
}) {
	const activeId =
		selectedProposalId && proposals.some((p) => p.id === selectedProposalId)
			? selectedProposalId
			: (proposals[0]?.id ?? "");
	const [detail, setDetail] = useState<ProposalDetail | null>(null);
	const [message, setMessage] = useState("");
	const readRef = useMemo(() => ({ read: held.can.read, run: action.run }), [held.can.read, action.run]);

	const refreshProposal = (proposalId: string, isCancelled?: () => boolean) => {
		if (!proposalId || !readRef.read) {
			setDetail(null);
			return;
		}
		const read = readRef.read;
		void readRef.run(async (ctx) => {
			const loaded = await read.loadProposal({ proposalId }, ctx);
			if (!isCancelled?.()) setDetail(loaded);
		});
	};

	useEffect(() => {
		if (!activeId || !held.can.read) {
			setDetail(null);
			return;
		}
		let cancelled = false;
		const read = held.can.read;
		const run = action.run;
		void run(async (ctx) => {
			const loaded = await read.loadProposal({ proposalId: activeId }, ctx);
			if (!cancelled) setDetail(loaded);
		});
		return () => {
			cancelled = true;
		};
	}, [activeId, held.can.read, action.run]);

	const beforeTargets = useMemo(() => {
		if (!detail?.baseYaml) return new Map<string, ReturnType<typeof specTargets>[number]>();
		const before = parseSpecYaml(detail.baseYaml).spec;
		return new Map(before ? specTargets(before).map((target) => [target.key, target]) : []);
	}, [detail?.baseYaml]);

	const afterTargets = useMemo(() => {
		if (!detail?.yaml) return new Map<string, ReturnType<typeof specTargets>[number]>();
		const after = parseSpecYaml(detail.yaml).spec;
		return new Map(after ? specTargets(after).map((target) => [target.key, target]) : []);
	}, [detail?.yaml]);

	async function decide(decision: "approved" | "rejected") {
		const edit = held.can.edit;
		if (!edit || !activeId) return;
		setMessage("判断を記録中…");
		await action.run(async (ctx) => {
			await edit.decideProposal({ proposalId: activeId, decision }, ctx);
			setMessage(
				decision === "approved"
					? "仕様に新しい版として適用しました。"
					: "仕様案を却下しました。仕様は変更されていません。",
			);
			refreshProposal(activeId);
		});
	}

	return (
		<main className="spec-version-page spec-proposal-page" lang="ja">
			<p>AI が作った変更案です。文書全体の承認や要素レビューとは別の判断です。適用するまで仕様は変わりません。</p>
			{proposals.length === 0 && <p>仕様案はまだありません。チャットで変更を相談できます。</p>}
			{proposals.length > 0 && (
				<label className="spec-proposal-select">
					仕様案
					<select
						value={activeId}
						onChange={(event) => {
							setMessage("");
							selectProposal(event.target.value);
						}}
					>
						{proposals.map((item) => (
							<option key={item.id} value={item.id}>
								{proposalStatusLabels[item.status] ?? item.status} · {item.summary} ·{" "}
								{formatDate(item.createdAt)}
							</option>
						))}
					</select>
				</label>
			)}
			{detail && (
				<div className="spec-proposal-body">
					<section className="spec-version-content">
						<h2>{detail.summary}</h2>
						<p>
							<strong>{proposalStatusLabels[detail.status] ?? detail.status}</strong> · 基準版{" "}
							<code>{detail.baseVersionId ?? "未作成（初回案）"}</code>
						</p>
						{detail.appliedVersionId && (
							<p>
								適用先の版: <code>{detail.appliedVersionId}</code>
							</p>
						)}
						{detail.stale && detail.status === "proposed" && (
							<p role="alert">
								基準版から仕様が変わっています。この案は適用できません。現在の版をもとに作り直してください。
							</p>
						)}
						<h3>影響の概要</h3>
						<p>{detail.impactSummary}</p>
						<h3>差分と影響する要素</h3>
						<p>{detail.changes.length} 件の安定 ID による変更</p>
						{detail.changes.map((change) => (
							<details key={`${change.change}:${change.key}`} className="spec-proposal-change">
								<summary>
									{changeLabels[change.change] ?? change.change} · {change.title}{" "}
									<small>
										{change.kind} · {change.id}
										{change.parentId ? ` / ${change.parentId}` : ""}
									</small>
								</summary>
								{change.change !== "added" && (
									<>
										<h4>基準版</h4>
										<pre className="spec-version-yaml">{stringify(beforeTargets.get(change.key)?.value)}</pre>
									</>
								)}
								{change.change !== "removed" && (
									<>
										<h4>提案</h4>
										<pre className="spec-version-yaml">{stringify(afterTargets.get(change.key)?.value)}</pre>
									</>
								)}
							</details>
						))}
						<details>
							<summary>提案 YAML 全文</summary>
							<pre className="spec-version-yaml">{detail.yaml}</pre>
						</details>
						{detail.baseYaml && (
							<details>
								<summary>基準版 YAML 全文</summary>
								<pre className="spec-version-yaml">{detail.baseYaml}</pre>
							</details>
						)}
					</section>
					<aside className="spec-version-feedback">
						<h2>根拠と未解決事項</h2>
						<h3>参照元</h3>
						<ol>
							{detail.sources.map((source, index) => (
								<li key={`${source.sourceRef}:${source.attachmentPath ?? "chat"}:${index}`}>
									<strong>{source.kind === "chat" ? "会話" : "添付資料"}</strong>
									<small>
										参照: {source.sourceRef}
										{source.attachmentPath ? ` · パス: ${source.attachmentPath}` : ""}
									</small>
									<p>位置: {source.locator}</p>
									<blockquote>{source.evidence}</blockquote>
									<small>
										対応する変更:{" "}
										{source.targetKeys
											.map((key) => detail.changes.find((c) => c.key === key)?.title ?? key)
											.join("、")}
									</small>
									{!source.evidenceVerified && (
										<small>引用内容は作成者の申告です。原本を確認してください。</small>
									)}
								</li>
							))}
						</ol>
						<h3>前提</h3>
						{detail.assumptions.length > 0 ? (
							<ul>
								{detail.assumptions.map((item, idx) => (
									<li key={`${idx}:${item}`}>{item}</li>
								))}
							</ul>
						) : (
							<p>なし</p>
						)}
						<h3>未解決の質問</h3>
						{detail.questions.length > 0 ? (
							<ul>
								{detail.questions.map((item, idx) => (
									<li key={`${idx}:${item}`}>{item}</li>
								))}
							</ul>
						) : (
							<p>なし</p>
						)}
						{detail.status === "proposed" && canEdit && (
							<div className="spec-proposal-actions">
								<Button disabled={action.pending || detail.stale} onClick={() => void decide("approved")}>
									この案を仕様に適用
								</Button>
								<Button variant="outline" disabled={action.pending} onClick={() => void decide("rejected")}>
									却下
								</Button>
							</div>
						)}
						{message && <output>{message}</output>}
					</aside>
				</div>
			)}
		</main>
	);
}

function ReviewsTab({
	versions,
	currentVersionId,
	selectedVersionId,
	selectVersion,
	held,
	action,
	canReview,
}: {
	versions: readonly SpecVersionSummary[];
	currentVersionId: string | null;
	selectedVersionId?: string;
	selectVersion: (id: string) => void;
	held: SpecHeld;
	action: SpecAction;
	canReview: boolean;
}) {
	const versionId =
		selectedVersionId && versions.some((v) => v.id === selectedVersionId)
			? selectedVersionId
			: (currentVersionId ?? versions[0]?.id ?? "");
	const [fromVersionId, setFromVersionId] = useState("");
	const [targetKey, setTargetKey] = useState("");
	const [detail, setDetail] = useState<VersionDetail | null>(null);
	const [changes, setChanges] = useState<readonly TargetChangeSummaryItem[]>([]);
	const [decision, setDecision] = useState<"approved" | "changes_requested" | "comment">("comment");
	const [comment, setComment] = useState("");
	const [message, setMessage] = useState("");

	const effectiveFrom =
		fromVersionId && versions.some((v) => v.id === fromVersionId)
			? fromVersionId
			: (versions.find((v) => v.id !== versionId)?.id ?? versionId);

	const refreshVersion = (targetVersion: string, baseVersion: string, isCancelled?: () => boolean) => {
		if (!targetVersion || !held.can.read) {
			setDetail(null);
			setChanges([]);
			return;
		}
		const read = held.can.read;
		void action.run(async (ctx) => {
			const loaded = await read.loadVersion({ versionId: targetVersion }, ctx);
			const compared = baseVersion
				? await read.compareVersions({ fromVersionId: baseVersion, toVersionId: targetVersion }, ctx)
				: { fromVersionId: targetVersion, toVersionId: targetVersion, changes: [] };
			if (!isCancelled?.()) {
				setDetail(loaded);
				setChanges(compared.changes);
			}
		});
	};

	useEffect(() => {
		if (!versionId || !held.can.read) {
			setDetail(null);
			setChanges([]);
			return;
		}
		let cancelled = false;
		const read = held.can.read;
		const run = action.run;
		void run(async (ctx) => {
			const loaded = await read.loadVersion({ versionId }, ctx);
			const compared = effectiveFrom
				? await read.compareVersions({ fromVersionId: effectiveFrom, toVersionId: versionId }, ctx)
				: { fromVersionId: versionId, toVersionId: versionId, changes: [] };
			if (!cancelled) {
				setDetail(loaded);
				setChanges(compared.changes);
			}
		});
		return () => {
			cancelled = true;
		};
	}, [versionId, effectiveFrom, held.can.read, action.run]);

	const spec = useMemo(() => (detail ? parseSpecYaml(detail.yaml).spec : undefined), [detail]);
	const targets = useMemo(() => (spec ? specTargets(spec) : []), [spec]);
	const selected = targets.find((t) => t.key === targetKey) ?? targets[0];

	async function saveElementReview() {
		const review = held.can.review;
		if (!review || !selected || !versionId) return;
		setMessage("記録中…");
		await action.run(async (ctx) => {
			await review.reviewElement({ versionId, targetKey: selected.key, decision, comment }, ctx);
			setComment("");
			setMessage("この版の要素に記録しました。");
			refreshVersion(versionId, effectiveFrom);
		});
	}

	if (versions.length === 0) {
		return (
			<main className="spec-version-page" lang="ja">
				<p>検証済みの保存版はまだありません。</p>
			</main>
		);
	}

	return (
		<main className="spec-version-page" lang="ja">
			<section className="spec-version-controls" aria-label="版の選択">
				<label>
					表示する版
					<select
						value={versionId}
						onChange={(event) => {
							setTargetKey("");
							selectVersion(event.target.value);
						}}
					>
						{versions.map((item) => (
							<option key={item.id} value={item.id}>
								{formatDate(item.createdAt)} · {item.id.slice(0, 8)}
								{item.id === currentVersionId ? " · 現在" : ""}
							</option>
						))}
					</select>
				</label>
				<label>
					比較元
					<select value={effectiveFrom} onChange={(event) => setFromVersionId(event.target.value)}>
						{versions.map((item) => (
							<option key={item.id} value={item.id}>
								{formatDate(item.createdAt)} · {item.id.slice(0, 8)}
							</option>
						))}
					</select>
				</label>
				<span>{versionId === currentVersionId ? "現在の保存版" : "過去の保存版"}</span>
			</section>

			{detail && (
				<div className="spec-version-grid">
					<aside className="spec-version-nav" aria-label="変更と要素">
						<h2>
							変更 <small>{changes.length}</small>
						</h2>
						{changes.map((change) => (
							<button
								key={`${change.change}:${change.key}`}
								type="button"
								onClick={() => {
									if (change.change === "removed" && effectiveFrom) {
										selectVersion(effectiveFrom);
									}
									setTargetKey(change.key);
								}}
							>
								<span>{changeLabels[change.change] ?? change.change}</span> {change.title}{" "}
								<small>
									{change.kind} · {change.id}
								</small>
							</button>
						))}
						<h2>この版の要素</h2>
						{targets.map((target) => (
							<button
								className={selected?.key === target.key ? "is-active" : ""}
								key={target.key}
								type="button"
								onClick={() => setTargetKey(target.key)}
							>
								{target.title}
								<small>
									{target.kind} · {target.id}
								</small>
							</button>
						))}
					</aside>

					<section className="spec-version-content">
						<div className="spec-version-meta">
							<strong>{spec?.title}</strong>
							<span>保存: {formatDate(detail.createdAt)}</span>
							<code>{versionId}</code>
						</div>
						{selected ? (
							<>
								<h2>{selected.title}</h2>
								<p>
									{selected.kind} · {selected.id}
									{selected.parentId ? ` / ${selected.parentId}` : ""}
								</p>
								<pre className="spec-version-yaml">{stringify(selected.value)}</pre>
							</>
						) : (
							<p>この版にレビュー対象の要素はありません。</p>
						)}
						<details>
							<summary>保存済み YAML 全文</summary>
							<pre className="spec-version-yaml">{detail.yaml}</pre>
						</details>
					</section>

					<aside className="spec-version-feedback" aria-label="要素レビュー">
						<h2>この版へのフィードバック</h2>
						<p>{versionId === currentVersionId ? "現在の版" : "過去の版"} · 文書全体の承認には反映されません。</p>
						{selected && canReview && (
							<>
								<label>
									判断
									<select
										value={decision}
										onChange={(event) => setDecision(event.target.value as typeof decision)}
									>
										{Object.entries(elementDecisionLabels).map(([value, label]) => (
											<option key={value} value={value}>
												{label}
											</option>
										))}
									</select>
								</label>
								<label>
									コメント
									<textarea
										maxLength={2000}
										value={comment}
										onChange={(event) => setComment(event.target.value)}
									/>
								</label>
								<Button
									disabled={action.pending || (decision === "comment" && !comment.trim())}
									onClick={() => void saveElementReview()}
								>
									記録する
								</Button>
							</>
						)}
						{message && <output>{message}</output>}
						<ol>
							{detail.feedback.map((item) => (
								<li key={item.id}>
									<strong>{elementDecisionLabels[item.decision] ?? item.decision}</strong> · {item.targetTitle}
									<small>
										{item.targetKind} · {item.reviewer} · {formatDate(item.createdAt)}
									</small>
									{!targets.some((target) => target.key === item.targetKey) && (
										<em>この保存版で対象を解決できません</em>
									)}
									{item.comment && <p>{item.comment}</p>}
								</li>
							))}
						</ol>
					</aside>
				</div>
			)}
		</main>
	);
}
