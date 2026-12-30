# UI仕様モデル（YAML）

この文書を仕様形式の正とする。実行時のスキーマ・参照検証は
[`shared/spec-schema.ts`](../shared/spec-schema.ts)、動作する一式の例は
[`specs/example.yaml`](../specs/example.yaml) を参照。
UIとエージェントは同じ Pi Roam の `studio.ui-spec.spec` Thing（Chord `thingValue` ストア）上のYAMLを共有メソッド／ツールで読み書きする。

## 検討する順序

1. `domain`: アクター・外部システムと管理対象データの構造・関係・用語を明らかにする。
2. `flows`: 業務全体の流れと関係者間の引き継ぎを整理し、システム利用の手順をユースケースへ結び付ける。
3. `useCases`: 事前／事後条件、基本系列、状態による分岐・例外を検討する。
4. `screens`: ユースケースを支える画面単位の機能と画面内状態遷移を定義する。
5. `screens[].components`: 画面内の操作、前提条件、結果を定義する。

これは編集の推奨順であり、段階を強制的にロックしない。未検討の段階は未定義のままにできる。
各段階の `notes` は決定理由・代替案・未決事項を残す自由記述。機能説明は `description`、
検討理由は `notes` と使い分ける。トップレベル `notes` は全体方針。

## YAML階層と画面の情報構造

- 情報はYAMLの所有階層に置く。トップレベルの `notes` は仕様全体の「全体方針」、`domain.notes` はデータ・用語全体のメモとして表示する。親のメモを子の詳細に混在させたり、各項目へ複製したりしない。
- `domain.notes` はセクション切替や項目の有無にかかわらず、データ・用語の領域に一度だけ表示する。個別のエンティティ・関連・用語・アクター・外部システムのメモは対象の詳細内に置く。フロー・ユースケースのメモと、その手順・分岐のメモもそれぞれの対象内に置く。
- 名称、定義、構造、条件、結果を主に表示する。補足の検討メモは初期状態で折りたたみ、短いラベルから展開できるようにする。空のメモには枠や代替文を表示しない。YAMLパスは通常の画面ラベルにせず、所属は配置と意味のある見出しで示す。
- 編集欄・YAML編集・生成一覧は、それぞれ編集や比較の用途を優先してメモを直接表示できる。折りたたみは表示上の扱いであり、メモの値や保存・レビューの意味は変更しない。

## 参照の表示

画面では参照先の名称を主に表示し、短いIDを補助に添える。同名の参照先がある場合は、候補を区別できる長さまでIDを表示する。参照先を解決できない場合は「未解決」とIDを表示する。YAMLと保存データの参照値はIDのまま保持し、ID入力欄やエラー診断ではIDを直接表示する。

## 必須構造（version 2.0 / 2.1）

```yaml
version: "2.0"
title: 検討中の仕様
notes: データの整理から着手する
domain:
  actors: []
  externalSystems: []
  entities: []
  relations: []
  terms: []
flows: []
useCases: []
screens: []
transitions: []
```

- `version: "2.0"` または `"2.1"`、`title`, `domain`, `flows`, `useCases`, `screens`, `transitions` はすべて必須。
- 既存の 2.0 はそのまま読める。2.1 では画面間・画面内のすべての遷移と、業務フローの明示接続に `id` が必須。2.0 の遷移・接続には `id` を指定しない。
- 文書構造はこの1形式に固定し、省略時の旧version補完や旧形式の自動変換は行わない。
- 各段階の未検討内容は空配列で明示する。画面を1件も作らずデータやユースケースの検討を開始できる。
- 以下で配列として定義する構造（エンティティの `fields`、フローの `steps`、ユースケースの条件・系列・分岐、画面の参照・部品・状態遷移）は省略せず、未定義なら `[]` を書く。業務フローの `edges` は直列形式では省略できる。制御ノードを含むフローでは `edges` が必須で、未接続なら `[]` を指定する。
- `notes`、単一の参照、説明など「任意」と示す値は省略できる。
- 未定義フィールドは検証エラー。部品の追加表示メタデータは `props` に置く。誤記した項目を黙って削除しない。
- IDは空でない安定した文字列。英小文字とハイフンを推奨するが日本語も使用可。

## データ・用語 `domain`

| フィールド                      | 形式・意味                                                                                     |
| ------------------------------- | ---------------------------------------------------------------------------------------------- |
| `notes`                         | 任意の検討メモ                                                                                 |
| `actors[]`, `externalSystems[]` | 必須配列。各項目は `id`, `title`, `description`（空でない説明）、任意 `notes`                  |
| `entities[]`                    | `id`, `title`, 必須 `extends[]`（上位エンティティID）, `fields[]`、任意 `description`, `notes` |
| `entities[].fields[]`           | 値項目。`id`, `title`, `type`（文字列）, 任意 `required`（真偽値）, `notes`                    |
| `relations[]`                   | `id`, `title`, `from`, `to`、任意 `notes`。各端は `{ entity, role, min, max }`                 |
| `terms[]`                       | `id`, `title`, `definition`, 任意 `entity`（説明対象）, `actorSet`, `entitySet`, `notes`       |

`actors`, `externalSystems`, `entities`, `relations`, `terms`, `extends`, `fields` は必須の配列。`type` は業務上の値型の記述であり、実行可能なSQL型ではない。アクターと外部システムのID空間は別。

`extends` は is-a（下位型から上位型への参照）で複数継承を許すが循環は不可。`relations` は独立した関連定義で、両端の `entity` は `{ kind: entity, id: <定義済みエンティティID> }`。`role` はその端が担う名前、`min` / `max` は**反対側の1件に対応する、この端の件数**。`max: null` は上限なし、`min: 0` は任意。`max` は正の整数か `null` で、有限の最大数は最小数以上。関連IDは文書内で一意。関連先を `fields[].entity` に重複定義しない。

`actorSet` と `entitySet` は用語の名前付き集合で、1用語にはどちらか一方だけ定義できる。葉は `{ kind: actor | term, id }`（アクター集合）または `{ kind: entity | term, id }`（エンティティ集合）。`term` は同種の集合を持つ用語だけ参照できる。複合式は `{ op: union | intersection | difference, operands: [式, 式, ...] }`。`union` はいずれか、`intersection` はすべてに属する型、`difference` は左から右を除外する差集合で**ちょうど2項**。空・単項演算、未知参照、型違い、用語間の循環は不可。これは定義済み型の集合式であり、レコードの条件判定や実データの評価はしない。エンティティの is-a と association は集合演算ではない。

EC例の `ストア利用者` は購入者と商品を確認する受注担当者の和集合。`配送対象商品` は商品型からデジタル商品型を除いた分類で、商品の型が配送商品とデジタル商品の二分類という明示的な前提を持つ。`デジタル定期購入商品` はデジタル商品と定期購入商品の交差で、配送軸と販売方式の両方に属する分類。業務状態や動的な在庫数は集合式に含めない。
関連では `在庫→商品` が任意の1対1、`注文→注文明細` が1対多、`商品↔カテゴリ` が任意の多対多を例示する。明細を通じた注文と商品の対応を別の直接関連として重複保存しない。

## 業務フロー `flows[]`

業務フローは「業務全体の流れ・関係者間のやり取り」、ユースケースは「1つのシステム利用目的の機能単位」。
人間の手作業や外部サービスの処理をユースケースに無理に置き換えない。

`id`, `title`, `steps[]` が必須。`goal`, `notes`, `edges[]` は任意。ただし `start` / `branch` / `end` の制御ノードを含む場合は `edges[]` も必須（未接続なら `[]`）。従来のフロー全体の自由文字列 `actor` は使用しない。

旧来の直列形式では各手順は `id`, `title`, `performer` が必須で、`useCase`（ユースケースID）と `notes` は任意。`kind` と `edges` を省略した既存仕様は、`steps` 配列順に進む直列フローとして扱う。

グラフ形式では `steps[]` に作業手順と制御ノードを並べ、`edges[]` で接続を明示する。`edges` を指定した場合、作業手順だけのフローも配列順ではなく接続に従う。作業手順は `kind: step`（省略可）に `title`, `performer` を持つ。制御ノードは次の形を取る。

| `kind`   | 必須フィールド        | 描画                                                  |
| -------- | --------------------- | ----------------------------------------------------- |
| `start`  | `id`, `kind`          | 開始ノード                                            |
| `branch` | `id`, `kind`, `title` | 条件を示す分岐ノード。任意で `performer` を指定可     |
| `end`    | `id`, `kind`          | 終了ノード。任意で担当アクターの `performer` を指定可 |

`edges[]` は `{ from, to, label, id, notes }` のうち `from`, `to` が必須。`from` / `to` は同じフローの手順または制御ノードID、`label` は分岐経路の条件・結果を示す。2.0では接続IDを指定せず、2.1では必須。ノードIDはフロー内で一意。直列形式では引き続き配列順が実行順で、グラフ形式では配列順は図の左から右への配置順、実際の経路は `edges` が決める。

`performer` は `{ kind: actors, refs: [<アクター参照>, ...] }` または
`{ kind: externalSystem, id: <domain.externalSystemsのID> }`。アクター参照は `{ kind: actor, id: <domain.actorsのID> }` または `{ kind: term, id: <actorSetを持つ用語ID> }`。`refs` は1件以上。複数件はその手順を担いうる参加者の集合で、共同実行や順序を意味しない。
アクターと外部システムは別のIDスコープで、同名IDでも種類で区別する。分岐ノードの任意の `performer` は `{ kind: actors, refs: [...] }` のみ指定でき、判定するアクター（またはアクター集合を持つ用語）を参照する。`start` に `performer` は指定できない。`end` には分岐と同じ形式のアクター担当を任意で指定できる。省略時は接続を終了ノードから逆向きに辿り、到達可能なノードのうち `steps` 配列で最後に現れるアクター担当を終了レーンとして表示する。複数経路が合流し意図と異なる場合は終了ノードに担当を明示する。到達可能なアクターがなければ制御レーンに置く。既存の担当未設定ノードもそのまま有効。

```yaml
flows:
  - id: intake
    title: 依頼受付
    goal: 依頼を登録し受付を通知する
    notes: 通知連携の詳細は次段階で検討する
    steps:
      - id: request
        title: 作業を依頼する
        performer: { kind: actors, refs: [{ kind: actor, id: requester }] }
      - id: register
        title: タスクを登録する
        performer: { kind: actors, refs: [{ kind: actor, id: member }] }
        useCase: create-task
      - id: notify
        title: 受付通知を送る
        performer: { kind: externalSystem, id: notification }
```

直列形式では配列順が業務の順序。隣り合う手順の実行者が変わると引き継ぎ／外部呼び出しを表す。手作業・外部処理・ユースケース未検討の手順は `useCase` を省略できる。

グラフ形式では、開始ノードは最大1つ、終了ノードは複数定義できる（どちらも検討途中では未設定可）。分岐ノードに出口を設定する場合は2つ以上にし、各経路に重複しない `label` を付ける。未接続のノード・分岐は検討途中として許可するが、出口が1つだけの分岐は不可。開始ノードに入る接続、終了ノードから出る接続、分岐以外のノードから複数の接続を出す定義も不可。定義済みの接続のみを検証し、到達性や循環を制限しない。複数経路の合流と、前の手順へ戻るループを許可する。接続はノードIDで参照する。`edges: []` はグラフの接続が未定義であることを示し、制御ノードを含むフローでも検討途中として使用できる。

```yaml
flows:
  - id: approval
    title: 申請の承認
    steps:
      - { id: start, kind: start }
      - id: submit
        title: 申請を提出する
        performer: { kind: actors, refs: [{ kind: actor, id: requester }] }
      - id: decision
        kind: branch
        title: 承認するか
        performer: { kind: actors, refs: [{ kind: actor, id: member }] }
      - id: revise
        title: 申請を修正する
        performer: { kind: actors, refs: [{ kind: actor, id: requester }] }
      - id: approve
        title: 承認を記録する
        performer: { kind: actors, refs: [{ kind: actor, id: member }] }
      - {
          id: end,
          kind: end,
          performer: { kind: actors, refs: [{ kind: actor, id: member }] },
        }
    edges:
      - { from: start, to: submit }
      - { from: submit, to: decision }
      - { from: decision, to: revise, label: 差し戻し }
      - { from: decision, to: approve, label: 承認 }
      - { from: revise, to: submit }
      - { from: approve, to: end }
```

空の `steps: []` は未検討を表す。参照先の定義と合わせた完全な例は `specs/example.yaml` を参照。

`spec-render-flow kind: flows` は、保存済みYAMLを正本とする BPMN 2.0 XML の図を返す。直列形式は配列順、グラフ形式は `edges` に従い、開始・終了・分岐・条件付き接続と担当レーンを変換する。開始ノードがないフローでは、入次数0のノード（閉路だけなら最初のノード）へつながる「開始」を表示用に補う。終了ノードに担当が未指定なら、最後に到達可能なアクターのレーンを表示用に推定する。いずれも元のYAMLは変更しない。BPMN Kitのレイアウトが制御レーンをプール外へ配置したりプール下部に余白を残したりする場合も、プールの上端・下端をレーン全体の上下端に揃える。アプリの BPMN Kit ビューアではパン・ズーム・ノード選択が可能で、選択から仕様項目に移動できる。編集は仕様の構造化フィールドで行い、BPMN XML の直接編集やインポートは行わない。AI も同じYAMLを提案経由で変更する。BPMN XML は保存せず、毎回YAMLから生成する。他の図（画面・ユースケース・状態）は引き続きMermaidで表示する。
スタジオのデータ・用語段階では、エンティティ・関連・用語・アクター・外部システムを独立した選択セクションとして表示する。アクター・用語・エンティティのID変更時は型付き参照を追従し、参照中の削除は先に置換が必要。関連IDは外部参照されない。業務フロー段階では参加者を参照名で表示・選択する。

## ユースケース `useCases[]`

| フィールド                        | 形式・意味                                                                                               |
| --------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `id`, `title`                     | 必須の識別子と名称                                                                                       |
| `actors`, `notes`                 | 必須の型付きアクター参照配列・任意の検討メモ                                                             |
| `entities`, `screens`             | 必須のエンティティID配列・画面ID配列（未定義は `[]`）                                                    |
| `preconditions`, `postconditions` | 必須の文字列配列（未検討は `[]`）                                                                        |
| `steps[]`                         | `id`, `title`, 任意 `screen`, `action: { screen, component }`, `notes`                                   |
| `branches[]`                      | `id`, `kind: alternate \| exception`, `from`, `condition`, `outcome`, 任意 `resumeAt`, `screen`, `notes` |

`steps` と `branches` は必須の配列。基本系列は `steps` の配列順。
`actors` は未検討なら `[]`。単一・複数とも同じ配列構造で、各参照は業務フローの `refs` と同じ `actor` / `term` 型。複数件は利用可能な役割の集合で、全員の同時参加を強制しない。外部システムはユースケースの利用アクターに含めない。
`from` と `resumeAt` は同一ユースケース内の手順ID。`resumeAt` 省略時はその分岐で終了。
`alternate` は条件別の代替系列、`exception` は失敗・異常系。
`screen` は画面ID、`action` はその画面内で空でない `action` を持つ部品への参照。
画面検討前はこれらの参照を省略できる。

## 画面 `screens[]`

`id`, `title`, `entities`（エンティティID配列）, `useCases`（ユースケースID配列）, `components[]`, `stateFlow` が必須。`description`, `notes` は任意。
画面全体の機能は `description`、画面間の移動はトップレベル `transitions`、画面内状態は `stateFlow` で表す。

```yaml
stateFlow:
  initial: editing
  notes: 失敗時も入力を保持する
  states:
    - { id: editing, title: 入力中 }
    - { id: saving, title: 保存中 }
  transitions:
    - { from: editing, to: saving, trigger: 保存, component: save-button }
```

`stateFlow` は `initial`, `states`, `transitions` を必ず持つ。未検討時は `{ initial: null, states: [], transitions: [] }`。
状態を1件以上定義した場合、`initial` にはその中の状態IDを指定する。
状態は `id`, `title`, 任意 `notes`。遷移は 2.1 では `id`, `from`, `to`, `trigger`、任意 `component`, `notes`。2.0 では遷移の `id` はない。
状態IDは画面内スコープ、`component` はその画面内の部品ID。状態・遷移配列の省略は不可。

## 部品・アクション `screens[].components[]`

`id`, `type` が必須。種類は `button`, `text`, `input`, `image`, `toggle`, `select`, `link`, `card`, `list`, `divider`, `navigation`。

| フィールド                         | 形式・意味                                         |
| ---------------------------------- | -------------------------------------------------- |
| `label`, `content`                 | 任意の表示ラベル・本文                             |
| `action`                           | 任意の安定した操作名／イベント名（例 `save-task`） |
| `useCases`                         | 任意の関連ユースケースID配列                       |
| `precondition`, `outcome`, `notes` | 任意の実行条件・結果・検討メモ                     |
| `placeholder`, `src`               | 任意の入力ヒント・画像URLや参照                    |
| `options`, `required`, `props`     | 任意の選択肢配列・必須真偽値・表示メタデータマップ |

画面内アクションの正は部品の `action`。別のアクション一覧を複製保存しない。

## 画面間遷移 `transitions[]`

`from`, `to` は画面ID、`trigger` は空でないイベント名、`notes` は任意。2.1 では各遷移の `id` も必須。
`trigger` はユーザー操作・外部イベントを表す自由記述。部品との対応はユースケースの `action` や画面内状態遷移の `component` で結び付ける。

## 検証・共有アクション

- `spec-load`: YAML・最新レビュー・レビュー履歴を取得。
- `spec-update`: 全YAMLを保存。構文エラーを含む下書きも保存可。ただし型が正しい文書に未知参照や循環等の関係エラーがある場合は保存を拒否。承認状態は下書きに戻るが履歴は保持。
  任意 `expectedUpdatedAt` を指定すると別編集の上書きを拒否。
- `spec-validate`: YAML構文・型、各スコープのID重複、全明示参照の整合を検査。
- `spec-edit`: 画面／部品／遷移のCRUD。`set_section` + `section: domain | flows | useCases` + `value` で段階を置換し、集合式・階層・関連・アクター参照を編集できる。
  画面間遷移の更新・削除は 2.1 の `transitionId` で指定し、追加する遷移にも `id` が必要。2.0 の遷移編集は移行後に行う。
  `update_screen` の `screen` パッチで `stateFlow` などを変更可能。保存前に全参照検証。
  画面の改名は参照を追従。参照を壊す削除は拒否（画面間遷移は画面削除時に除去）。複数段階同時編集には `spec-update`。
- `spec-render-wireframe`: 文字をエスケープしたHTMLフラグメント。
- `spec-render-flow`: 既定 `kind: screens`、追加 `flows` / `useCases` / `states`。任意 `selectedId` で業務フロー／ユースケース／画面を選ぶ。`flows` は `{ format: "bpmn", diagrams: [{ id, xml }] }`、それ以外は `{ format: "mermaid", mermaid }` を返す。
- `spec-review`: `approved` / `changes_requested` と任意コメント、`stage`（既定 `screens`）、任意 `expectedUpdatedAt`。
  承認は保存済み文書全体に対する決定。`stage` は検討の焦点。形式・参照が無効な仕様はレビュー不可。
- `spec-migrate`: 保存済みで検証済みの 2.0 を明示的に 2.1 へ移行。`expectedUpdatedAt` が必要。画面遷移・状態遷移・業務フロー接続に対し、内容から決定的な ID を作る。完全に同じ遷移や生成 ID の衝突は位置付きエラーとして報告し、内容の明確化を求める。通常の読込では移行しない。
- `spec-generated-lists`: 保存済み YAML から画面一覧と項目・操作一覧を読み取り専用で生成する。未定義の値は補完せず、別データとして保存しない。

ID重複はアクター・外部システム・エンティティ・関連・用語・フロー・ユースケース・画面、および各親のフィールド／フロー手順・制御ノード／フロー接続／ユースケース手順・分岐／部品／状態のスコープで検出する。2.1 では画面間遷移と各画面の状態遷移スコープも検出する。
参照の存在を検証し、網羅性（例: 全例外の検討済み）を推定したり承認したりはしない。

## 検討過程・レビュー履歴

`notes` はYAMLとともに編集・保持する。レビュー履歴は同じSQLレコードの `review_history` に追記し、
`id`, `stage`, `status`, `comment`, `createdAt`, `documentHash`（保存YAMLのSHA-256）を保持する。
保存し直しても履歴は消さない。`reviewStatus` / `reviewComment` は最新の判断を表す。
2.1 への移行は新しい保存スナップショットとして現在の判断を下書きに戻す。過去のレビュー履歴と `documentHash` は変更せず、その時点の旧 YAML に対する判断として残す。
レビューは追記専用だが、仕様の全版復元・差分監査・レビュー者の証明までは提供しない。

## 保存版と要素別レビュー（P2）

検証済みYAMLの保存ごとに不変の保存版を作り、版ID・保存時刻・YAML・SHA-256をSQLに保持する。同一YAMLの再保存は新しい版を作らず、現在の全体レビュー判断も変えない。検証エラーを含む下書きは編集可能な現在行に保存するが、保存版にはしない。旧データの検証済み現在行は初回の版参照時に保存版として登録する。2.0から2.1への明示移行も新しい保存版となる。

`spec-version-list`で版を列挙し、`spec-version-load`で選択版のYAML・安定要素一覧・要素別フィードバックを読む。`spec-version-compare`は2つの版IDを指定し、安定ID（親IDでスコープを区別）による追加・削除・変更を返す。2.0のIDなし遷移・業務フロー接続は個別要素の差分・レビュー対象にならない。2.0の接続内容の変更は親フローの差分に含める。推測による影響参照は表示しない。

`spec-element-review`は選択保存版の存在する安定要素キーに `approved` / `changes_requested` / `comment` を追記する。版ID、要素キーと保存時の名称、レビュー者メールアドレス、時刻、判断とコメントを保持する。後続版で要素が改名・削除されても元の版で閲覧できる。要素別の判断は全体の `reviewStatus` に反映しない。`spec-review`の全体判断は従来通りで、今後の記録には版IDも添える。過去のハッシュだけを持つ全体レビュー履歴も保持する。新しい版へレビューを自動継承しない。

スタジオの画面・ユースケース・状態図に限りMermaidソース編集は一時的な描画確認。YAMLへの逆変換・保存は行わない。業務フローはBPMN Kitの表示を利用し、構造化YAMLで編集する。
図を永続変更するには、対応するフロー／画面状態／遷移を編集する。

## AI 仕様案（P3）

Pi Roam 版（`studio.ui-spec`）では、`edit` ティック（`updateYaml` / `editStructured` / `migrateTo21` / `decideProposal`）を `for: "people"` として人のみに限定する。新規仕様の最初の有効な 2.0 骨格は、会話後に `proposal_preview`（`baseVersionId: null`）で対象要素キーを確認し、`bootstrap` ツールで未承認の初回提案として保存する。正本は空のまま保持され、人が **AI 仕様案** タブで明示承認すると最初の保存版となる。その後の AI 作成変更は `proposal_create` で現在の保存版 ID を基準に提案する。完全な候補 YAML は既存の形式・参照検証を通る必要があり、提案作成は正本を変更しない。提案は `proposed`、`approved`、`rejected` の状態を持ち、文書全体の `reviewStatus` と要素別レビューの判断とは独立する。

提案には要約、影響の説明、前提、未解決の質問、会話・添付資料の出典（`sourceRef`、任意の `attachmentPath`、`locator`、`evidence`、`targetKeys`）を記録し、全変更要素に出典を対応付ける。Pi Roam v1 では他プラグインから会話本文を読み取って完全一致照合する API が公開されていないため、引用内容は作成者の申告（`evidenceVerified: false`）として画面に明示する。

`proposal_preview` は保存せずに候補の変更要素キーを返し、出典の対応付けに使う。**AI 仕様案** タブと `proposals` ツールで基準版、安定 ID による追加・削除・変更、各要素の前後、出典、前提、質問を確認する。子要素の順序変更は親要素の差分として表示する。2.0 の ID なし遷移は版間比較と同じく個別差分にならず、接続内容の変更は親フローの差分に含める。`decideProposal` は人のみが操作できる明示判断で、承認時は現在の版 ID が基準版と一致する場合にだけ候補を新しい保存版として適用し、全体レビューを下書きに戻す。競合時はエラーを返し、再提案が必要。却下時は正本を変更しない。
