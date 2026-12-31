// End-to-end headless browser test for UI Spec Studio (`SpecView`) via Pi Roam `openPage`.
// Uses `stagePlugin()` so Chord resolves `/v1/harness` outside the plugin's own root.

import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, openPage, owner, targetPath, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { stringify } from "yaml";
import { SpecKind, SpecView } from "../contract.ts";
import { analyzeSpecCoverage } from "../shared/spec-coverage.ts";
import type { UiSpec } from "../shared/spec-schema.ts";
import { parseSpecYaml } from "../shared/spec-utils.ts";
import { stagePlugin } from "./stage-plugin.ts";

const E2E_SUBSCRIPTION_SPEC: UiSpec = {
	version: "2.0",
	title: "定期購読・注文管理",
	notes: "会員が定期プランを申し込み、決済と初回出荷までを管理する業務仕様。",
	domain: {
		notes: "退会・返金・外部決済障害時の扱いは監査で洗い出して決定台帳に記録する。",
		entities: [
			{
				id: "customer",
				title: "会員",
				description: "定期購読を契約する顧客情報",
				extends: [],
				fields: [
					{ id: "email", title: "メールアドレス", type: "string", required: true },
					{ id: "phone", title: "電話番号", type: "string", required: true },
					{ id: "address", title: "配送先住所", type: "string", required: true },
				],
			},
			{
				id: "order",
				title: "定期注文",
				description: "月額プランの申込と決済記録",
				extends: [],
				fields: [
					{ id: "plan", title: "プラン名", type: "enum: スタンダード / プレミアム", required: true },
					{ id: "amount", title: "決済金額", type: "number", required: true },
					{ id: "status", title: "注文状態", type: "enum: 申込中 / 決済完了 / 出荷済み", required: true },
				],
			},
		],
		relations: [
			{
				id: "customer-orders",
				title: "会員の定期注文",
				from: { entity: { kind: "entity", id: "customer" }, role: "申込者", min: 1, max: 1 },
				to: { entity: { kind: "entity", id: "order" }, role: "注文", min: 0, max: null },
			},
		],
		terms: [
			{
				id: "active-plan",
				title: "有効プラン",
				definition: "決済が完了し出荷対象となっている定期注文",
				entity: "order",
			},
		],
		actors: [
			{
				id: "buyer",
				title: "購入者",
				description: "定期プランを申し込み、商品を受け取る利用者",
			},
			{
				id: "operator",
				title: "運用管理者",
				description: "注文確認・初回出荷および問い合わせ対応を行う担当者",
			},
		],
		externalSystems: [
			{
				id: "payment-gw",
				title: "決済ゲートウェイ",
				description: "クレジットカード決済を処理する外部決済基盤",
			},
		],
	},
	flows: [
		{
			id: "subscription-checkout",
			title: "定期購読の申込と初回出荷",
			goal: "購入者の申込から決済・出荷手配までを漏れなく完了させる",
			notes: "初回版では正常系を記載。障害・差戻し・解約フローは監査後に追記する。",
			steps: [
				{
					id: "browse",
					title: "プランを比較・選択する",
					performer: { kind: "actors", refs: [{ kind: "actor", id: "buyer" }] },
				},
				{
					id: "apply",
					title: "定期プランを申し込む",
					useCase: "subscribe-plan",
					performer: { kind: "actors", refs: [{ kind: "actor", id: "buyer" }] },
				},
				{
					id: "charge",
					title: "初回決済を実行する",
					performer: { kind: "externalSystem", id: "payment-gw" },
				},
				{
					id: "fulfill",
					title: "注文を確認して出荷手配する",
					performer: { kind: "actors", refs: [{ kind: "actor", id: "operator" }] },
				},
				{
					id: "deliver",
					title: "初回商品と確認通知を受け取る",
					performer: { kind: "actors", refs: [{ kind: "actor", id: "buyer" }] },
				},
			],
		},
	],
	useCases: [
		{
			id: "subscribe-plan",
			title: "定期プランを申し込む",
			actors: [{ kind: "actor", id: "buyer" }],
			entities: ["customer", "order"],
			screens: ["catalog", "checkout", "complete"],
			preconditions: ["プラン一覧が公開されている"],
			postconditions: ["定期注文が決済完了で登録される"],
			steps: [
				{
					id: "select-plan",
					title: "プラン一覧から申込へ進む",
					screen: "catalog",
					action: { screen: "catalog", component: "apply-plan" },
				},
				{
					id: "fill-info",
					title: "連絡先・配送先とプランを入力する",
					screen: "checkout",
				},
				{
					id: "submit-order",
					title: "注文と決済を実行する",
					screen: "checkout",
					action: { screen: "checkout", component: "submit-order" },
				},
				{
					id: "show-complete",
					title: "申込完了画面を確認する",
					screen: "complete",
				},
			],
			branches: [
				{
					id: "missing-address",
					kind: "alternate",
					from: "submit-order",
					condition: "配送先住所が未入力",
					outcome: "入力エラーを表示して修正を促す",
					resumeAt: "fill-info",
					screen: "checkout",
				},
			],
		},
	],
	screens: [
		{
			id: "catalog",
			title: "プラン一覧",
			description: "提供中の定期購読プランを比較し、申込画面へ進む。",
			entities: ["order"],
			useCases: ["subscribe-plan"],
			stateFlow: {
				initial: "browsing",
				states: [{ id: "browsing", title: "一覧表示中" }],
				transitions: [],
			},
			components: [
				{ type: "text", id: "heading", content: "定期購読プラン" },
				{ type: "list", id: "plan-list", label: "利用可能プラン" },
				{
					type: "button",
					id: "apply-plan",
					label: "このプランで申し込む",
					action: "open-checkout",
					useCases: ["subscribe-plan"],
					outcome: "申込・決済入力画面へ遷移する",
				},
			],
		},
		{
			id: "checkout",
			title: "申込・決済入力",
			description: "会員情報と配送先を入力し、初回決済を実行する。",
			entities: ["customer", "order"],
			useCases: ["subscribe-plan"],
			stateFlow: {
				initial: "editing",
				states: [
					{ id: "editing", title: "入力中" },
					{ id: "charging", title: "決済処理中" },
					{ id: "done", title: "申込完了" },
				],
				transitions: [
					{ from: "editing", to: "charging", trigger: "注文確定", component: "submit-order" },
					{ from: "charging", to: "done", trigger: "決済成功" },
				],
			},
			components: [
				{ type: "input", id: "email-input", label: "メールアドレス", required: true },
				{ type: "input", id: "address-input", label: "配送先住所", required: true },
				{
					type: "button",
					id: "submit-order",
					label: "申し込んで決済する",
					action: "submit-order",
					useCases: ["subscribe-plan"],
					precondition: "必須項目が入力済み",
					outcome: "決済後に申込完了画面へ遷移する",
				},
			],
		},
		{
			id: "complete",
			title: "申込完了",
			description: "申込番号と初回出荷予定を表示する。",
			entities: ["order"],
			useCases: ["subscribe-plan"],
			stateFlow: {
				initial: "shown",
				states: [{ id: "shown", title: "完了表示" }],
				transitions: [],
			},
			components: [
				{ type: "text", id: "done-heading", content: "お申し込みを受け付けました" },
				{ type: "text", id: "order-number", content: "注文番号を表示" },
			],
		},
	],
	transitions: [
		{ from: "catalog", to: "checkout", trigger: "apply-plan.click" },
		{ from: "checkout", to: "complete", trigger: "submit-order.submit" },
	],
};

const E2E_SUBSCRIPTION_SPEC_YAML = stringify(E2E_SUBSCRIPTION_SPEC);

const E2E_REVISED_SPEC: UiSpec = {
	...E2E_SUBSCRIPTION_SPEC,
	useCases: E2E_SUBSCRIPTION_SPEC.useCases.map((uc) =>
		uc.id === "subscribe-plan"
			? {
					...uc,
					branches: [
						...uc.branches,
						{
							id: "payment-timeout",
							kind: "exception" as const,
							from: "submit-order",
							condition: "決済ゲートウェイ応答タイムアウト",
							outcome: "冪等キーで決済結果を確認し、二重課金を防いで再試行を案内する",
							resumeAt: "fill-info",
							screen: "checkout",
						},
					],
				}
			: uc,
	),
	transitions: [
		...E2E_SUBSCRIPTION_SPEC.transitions,
		{ from: "complete", to: "catalog", trigger: "back-to-catalog.click" },
	],
};

const E2E_REVISED_SPEC_YAML = stringify(E2E_REVISED_SPEC);

it("renders UI Spec Studio Plan B workflow, styled BPMN/Mermaid diagrams, dark mode, and triggers no CSP violations", async () => {
	const parsedCheck = parseSpecYaml(E2E_SUBSCRIPTION_SPEC_YAML);
	assert.deepEqual(parsedCheck.issues, [], "E2E fixture spec must be schema-valid");
	assert.ok(parsedCheck.spec, "E2E fixture spec must parse");
	const coverageCheck = analyzeSpecCoverage(parsedCheck.spec);
	assert.ok(coverageCheck.domainSignals.length >= 4, "Expected all 4 domain signals to trigger");
	const revisedCheck = parseSpecYaml(E2E_REVISED_SPEC_YAML);
	assert.deepEqual(revisedCheck.issues, [], "E2E revised proposal spec must be schema-valid");

	const shotsDir = process.env.E2E_SHOTS_DIR;
	const staged = stagePlugin();
	const page = await openPage({ plugins: [staged.dir], as: owner, viewport: DESKTOP }, context);
	const shot = async (filename: string) => {
		if (!shotsDir) return;
		await page.browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
		await page.browser.screenshot(join(shotsDir, filename));
	};

	try {
		const things = await thingsStore(page.server.host, context);
		const pi = things.pi;
		const spec = await things.make(
			{
				workspace: pi,
				kind: SpecKind.name,
				name: "定期購読・注文管理",
				input: { yaml: E2E_SUBSCRIPTION_SPEC_YAML },
				by: { kind: "person", person: page.as.person },
			},
			context,
		);
		await page.open(
			targetPath([pi], { kind: "thing", workspace: pi, thing: spec }, { kind: "view", view: SpecView }),
		);
		await page.browser.wait('document.body.innerText.includes("UI仕様スタジオ")');
		await page.browser.wait('document.body.innerText.includes("データ・用語")');
		await page.browser.wait('document.body.innerText.includes("ヌケモレ・決定台帳")');
		await page.browser.wait('document.body.innerText.includes("AI 仕様案")');
		await page.browser.wait('document.body.innerText.includes("版別レビュー")');

		await page.browser.evaluate(
			'window.__cspViolations = []; document.addEventListener("securitypolicyviolation", (e) => window.__cspViolations.push({ directive: e.violatedDirective, blocked: e.blockedURI, sample: e.sample }));',
		);

		// Shot 1: Stage 1 (Domain / Entities)
		await page.browser.wait('document.body.innerText.includes("会員")');
		await shot("01-editor-domain.png");

		// Shot 2: Stage 2 (Business flow BPMN 2.0 via @bpmnkit/canvas)
		await page.browser.click("nav.spec-stage-nav button:nth-of-type(2)");
		await page.browser.wait(
			'document.querySelector(".spec-bpmn-canvas .bpmnkit-canvas-host > svg") !== null && (document.querySelector(".spec-bpmn-canvas .bpmnkit-canvas-host > svg > g")?.getAttribute("transform") ?? "").startsWith("translate(")',
		);
		const bpmn = await page.browser.evaluate<{
			width: number;
			height: number;
			shapeFill: string | null;
			shapeStrokeWidth: string | null;
			edgeFill: string | null;
			transform: string;
		}>(`(() => {
			const svg = document.querySelector(".spec-bpmn-canvas .bpmnkit-canvas-host > svg");
			const rect = svg?.getBoundingClientRect();
			const shape = svg?.querySelector(".bpmnkit-shape-body");
			const edge = svg?.querySelector(".bpmnkit-edge-path");
			const viewportG = svg?.querySelector("g");
			return {
				width: rect?.width ?? 0,
				height: rect?.height ?? 0,
				shapeFill: shape ? getComputedStyle(shape).fill : null,
				shapeStrokeWidth: shape ? getComputedStyle(shape).strokeWidth : null,
				edgeFill: edge ? getComputedStyle(edge).fill : null,
				transform: viewportG?.getAttribute("transform") ?? "",
			};
		})()`);
		assert.ok(bpmn.width > 400, `Expected BPMN SVG width > 400, got ${bpmn.width}`);
		assert.ok(bpmn.height >= 300, `Expected BPMN SVG height >= 300, got ${bpmn.height}`);
		assert.notEqual(bpmn.shapeFill, "rgb(0, 0, 0)", "BPMN shape must not fall back to black fill");
		assert.notEqual(bpmn.shapeStrokeWidth, "0px", "BPMN shape must have visible stroke width");
		assert.equal(bpmn.edgeFill, "none", "BPMN edge path must not be filled");
		assert.ok(bpmn.transform.startsWith("translate("), `Expected fitted transform, got ${bpmn.transform}`);
		await page.browser.evaluate('document.querySelector(".spec-bpmn-canvas")?.scrollIntoView({ block: "end" })');
		await shot("02-editor-bpmn-flow.png");

		// Shot 3: Stage 3 (Use cases Mermaid via @earendil-works/elanor-markdown/react) + zoom 125%
		await page.browser.click("nav.spec-stage-nav button:nth-of-type(3)");
		await page.browser.click(".spec-stage-detail details.spec-disclosure > summary");
		await page.browser.wait(
			'document.querySelector(".spec-flow-canvas figure[data-state=\\"drawn\\"] svg") !== null',
		);
		await page.browser.click('.spec-diagram-zoom button[aria-label="拡大"]');
		await page.browser.wait('document.querySelector(".spec-flow-canvas")?.getAttribute("data-zoom") === "125"');
		await page.browser.evaluate('document.querySelector(".spec-flow-canvas")?.scrollIntoView({ block: "center" })');
		await shot("03-editor-mermaid-usecase.png");

		// Shot 4: Mode tab 2 — Gap audit & Decision Log (~audit) static coverage & domain signals
		await page.browser.click("nav.spec-mode-tabs button:nth-child(2)");
		await page.browser.wait('document.body.innerText.includes("ヌケモレ監査・決定台帳")');
		await page.browser.wait('document.body.innerText.includes("個人情報・アカウント・認証")');
		await page.browser.wait('document.body.innerText.includes("決済・課金・契約・注文")');
		await page.browser.wait('document.body.innerText.includes("外部連携")');
		await page.browser.wait('document.body.innerText.includes("複数ロール・権限・統制")');
		await page.browser.click(".spec-coverage-section details.spec-disclosure > summary");
		await page.browser.wait('document.querySelectorAll(".spec-gap-row").length > 0');
		await page.browser.evaluate('document.querySelector(".spec-audit-page")?.scrollTo({ top: 0 })');
		await shot("04-audit-static-coverage-signals.png");

		// Click first static gap's "指摘に登録" button to verify UI registration
		await page.browser.click(".spec-gap-row button");
		await page.browser.wait('document.body.innerText.includes("を指摘一覧へ登録しました。")');

		// Simulate AI audit agent reporting 4-perspective findings + 1 open Decision Topic
		const agentSession = ids.session("audit-4lens-01");
		await things.setRole(
			{
				workspace: pi,
				party: { kind: "agent", session: agentSession },
				role: "editor",
				source: { kind: "person", person: page.as.person },
				by: { kind: "person", person: page.as.person },
			},
			context,
		);
		const seeded = await page.server.host.root(
			async (ctx) => {
				const ref = await ctx.get(SpecKind.contract, { workspace: pi, thing: spec });
				const reported = await ref.reportFindings!(
					{
						findings: [
							{
								perspective: "exception_edge",
								severity: "blocker",
								title: "決済タイムアウト・二重課金防止フローの欠落",
								detail: "決済ゲートウェイ応答遅延時の再試行制御・冪等キー確認が未定義。",
								missingFlowOrUseCase: "決済結果照会・再試行・保留案内を含む例外分岐を追加する。",
								targetKeys: ["useCase:subscribe-plan", "flow:subscription-checkout"],
							},
							{
								perspective: "user_journey",
								severity: "blocker",
								title: "申込完了後の解約・プラン変更導線の欠落",
								detail: "完了画面以降に行き止まりとなり、購入者が契約確認・解約を行えない。",
								missingFlowOrUseCase: "契約管理・プラン変更・解約申請のユースケースと画面導線を追加する。",
								targetKeys: ["screen:complete", "useCase:subscribe-plan"],
							},
							{
								perspective: "business_ops",
								severity: "warning",
								title: "運用管理者の出荷差戻し・在庫欠品時フローの欠落",
								detail: "購入者→決済→運用管理者へ引き継がれるが、欠品や住所不備時の差戻し手順がない。",
								missingFlowOrUseCase: "運用管理者による保留・再連絡・出荷キャンセル業務フローを追加する。",
								targetKeys: ["flow:subscription-checkout", "actor:operator"],
							},
							{
								perspective: "legal_compliance",
								severity: "blocker",
								title: "特定商取引法に基づく解約条件表示と退会時個人情報削除ポリシーの欠落",
								detail: "定期購入の解約期限表示・法定保管期間・退会時の個人情報匿名化ルールが未定義。",
								missingFlowOrUseCase: "最終確認画面での契約条件明示と退会・データ削除UCを定義する。",
								targetKeys: ["entity:customer", "entity:order"],
							},
						],
					},
					ctx,
				);
				const linkedIds = reported.added
					.filter((f) => f.perspective === "legal_compliance" || f.perspective === "user_journey")
					.map((f) => f.id);
				await ref.proposeDecision!(
					{
						perspective: "legal_compliance",
						topic: "定期購読の解約受付方式と個人情報削除猶予期間",
						question:
							"解約導線をマイページ完結にするか、窓口申請にするか。また退会後の個人データ保持期間をどう定めるか。",
						options: [
							{
								id: "self-service-30d",
								label: "マイページ即時解約＋退会後30日で個人情報匿名化",
								prosCons:
									"特商法・ユーザ自己完結性に優れ問い合わせ負荷も低減／即時解約画面と匿名化バッチの実装が必要",
							},
							{
								id: "support-legal-only",
								label: "サポート窓口申請による月末解約＋法定保管のみ維持",
								prosCons: "初期開発工数を抑えられる／運用負荷が高く解約容易性の面で法的リスクが残る",
							},
						],
						recommendedOptionId: "self-service-30d",
						targetKeys: ["entity:customer", "entity:order", "screen:complete"],
						sourceRef: "session/audit-4lens-01",
						relatedFindingIds: linkedIds,
					},
					ctx,
				);
				const doc = await ref.loadDoc!({}, ctx);
				return { currentVersionId: doc.currentVersionId };
			},
			context,
			{ principal: { kind: "worker", session: agentSession } },
		);

		// Shot 5: Live-updated Findings + open Decision card with human rationale typed
		await page.browser.wait('document.body.innerText.includes("決済タイムアウト・二重課金防止フローの欠落")');
		await page.browser.wait('document.body.innerText.includes("定期購読の解約受付方式と個人情報削除猶予期間")');
		await page.browser.evaluate('document.querySelector(".spec-audit-grid")?.scrollIntoView({ block: "start" })');
		await page.browser.type(
			".spec-decision-resolve textarea",
			"特商法ガイドラインおよびユーザ自己完結性を重視し、次回更新日前日までのマイページ即時解約と30日後匿名化を採択する",
		);
		await shot("05-audit-findings-and-open-decision.png");

		// Shot 6: Human confirms decision -> auto-transitions linked findings to addressed
		await page.browser.click(".spec-decision-resolve button");
		await page.browser.wait('document.body.innerText.includes("決定済み 1件")');
		await page.browser.wait(
			'document.body.innerText.includes("決定: マイページ即時解約＋退会後30日で個人情報匿名化")',
		);
		await page.browser.evaluate('document.querySelector(".spec-audit-grid")?.scrollIntoView({ block: "start" })');
		await shot("06-audit-decision-confirmed.png");

		// Submit a source-backed AI proposal addressing exception branch & dead-end return transition
		await page.server.host.root(
			async (ctx) => {
				const ref = await ctx.get(SpecKind.contract, { workspace: pi, thing: spec });
				const preview = await ref.previewProposal!(
					{ baseVersionId: seeded.currentVersionId, yaml: E2E_REVISED_SPEC_YAML },
					ctx,
				);
				await ref.createProposal!(
					{
						baseVersionId: seeded.currentVersionId,
						yaml: E2E_REVISED_SPEC_YAML,
						summary: "決済タイムアウト例外分岐と完了画面からの戻り導線を追加",
						impactSummary:
							"UC subscribe-plan に決済タイムアウト時の冪等確認・再試行例外を追加し、complete → catalog の遷移を追加して行き止まりを解消。",
						sources: [
							{
								kind: "chat",
								sourceRef: "session/audit-4lens-01",
								locator: "決定台帳・4観点監査結果",
								evidence: "決済タイムアウト時の二重課金防止フローと申込完了画面後の戻り導線を追加する合意。",
								targetKeys: preview.changes.map((c) => c.key),
							},
						],
						assumptions: ["決済ゲートウェイが冪等キー照会APIを提供する"],
						questions: ["退会・解約画面のワイヤーフレームは次回の提案で追加するか？"],
					},
					ctx,
				);
			},
			context,
			{ principal: { kind: "worker", session: agentSession } },
		);

		// Verify context-mining & collaborative Canvas export strip inside `~audit`
		await page.browser.evaluate('document.querySelector(".spec-audit-tool-strip")?.scrollIntoView({ block: "end" })');
		await page.browser.wait('document.body.innerText.includes("会話履歴・過去セッションからの決定マイニング")');
		await page.browser.wait('document.body.innerText.includes("Canvas 俯瞰・選択肢比較ボード")');
		await page.browser.click('section[aria-label="Canvas 俯瞰・選択肢比較ボード"] button');
		await page.browser.wait('document.body.innerText.includes("仕様俯瞰・ギャップマップ")');
		await page.browser.evaluate('document.querySelector(".spec-audit-tool-strip")?.scrollIntoView({ block: "end" })');
		await shot("09-audit-context-and-canvas.png");

		// Shot 7: Mode tab 3 — AI Proposals (~proposals) diff view & human apply
		await page.browser.wait('document.body.innerText.includes("AI 仕様案 (1)")');
		await page.browser.click("nav.spec-mode-tabs button:nth-child(3)");
		await page.browser.wait(
			'document.body.innerText.includes("決済タイムアウト例外分岐と完了画面からの戻り導線を追加")',
		);
		await page.browser.wait('document.body.innerText.includes("この案を仕様に適用")');
		await page.browser.evaluate('document.querySelectorAll(".spec-proposal-change")[1]?.setAttribute("open", "")');
		await shot("07-ai-proposal-and-version-diff.png");

		// Apply proposal as human editor and verify Version Reviews (~reviews) shows applied version
		await page.browser.click(".spec-proposal-actions button");
		await page.browser.wait('document.body.innerText.includes("仕様に新しい版として適用しました。")');
		await page.browser.click("nav.spec-mode-tabs button:nth-child(4)");
		await page.browser.wait('document.body.innerText.includes("表示する版")');

		// Shot 8: Dark mode verification on Business Flow BPMN diagram
		await page.browser.colorScheme("dark");
		await page.browser.evaluate('document.documentElement.dataset.colorScheme = "dark"');
		await page.browser.click("nav.spec-mode-tabs button:nth-child(1)");
		await page.browser.click("nav.spec-stage-nav button:nth-of-type(2)");
		await page.browser.wait(
			'document.querySelector(".spec-bpmn-canvas .bpmnkit-canvas-host > svg > g")?.getAttribute("transform")?.startsWith("translate(")',
		);
		await page.browser.evaluate('document.querySelector(".spec-bpmn-canvas")?.scrollIntoView({ block: "end" })');
		const darkBg = await page.browser.evaluate<string>(
			'getComputedStyle(document.querySelector(".spec-studio")).backgroundColor',
		);
		assert.notEqual(darkBg, "rgb(255, 255, 255)", `Expected dark background, got ${darkBg}`);
		await shot("08-dark-mode-verification.png");

		const violations =
			await page.browser.evaluate<
				Array<{
					directive: string;
					blocked: string;
					sample: string;
				}>
			>("window.__cspViolations");
		assert.deepEqual(violations, []);
	} finally {
		await page.close(context);
	}
});
