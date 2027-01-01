[English](README.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [日本語](README.ja.md)

# Sitebrew

**いくつかの質問に答えるだけ。完成したウェブサイトが三つできます。気に入った一つを残してください。**

Sitebrew は Claude Code、Codex、Antigravity で使う AI ネイティブのウェブサイト制作プラグインです。作りたいサイトをふだんの言葉で説明すると、異なる候補を三つ作り、`<100ms` でレイアウトや見出しの不備を自動修復し、Sitebrew Studio で比較・ピン編集したうえで Next.js + shadcn/ui のコード（100ms 未満の高速静的出力 `out/` を含む）を自分のフォルダーに書き出します。コードを書く必要も開始時の API キーも不要です。Cloudflare Workers Static Assets（`wrangler.jsonc`）を含む八つのデプロイ先から選び、検索や AI 検索での見つけやすさの監査を `optbrew` に引き継げます。

現在のバージョン `v2.2.1` · MIT-NC ライセンス · Windows、macOS、Linux

## レシピのショーケース

| 市民サービス | 根拠ノート | イラストのブランド |
| --- | --- | --- |
| ![市民サービス](docs/assets/showcase-1.png) | ![根拠ノート](docs/assets/showcase-2.png) | ![イラストのブランド](docs/assets/showcase-3.png) |

上の三つの例は架空の韓国語の内容です。Sitebrew は韓国語または英語のサイトを作れます。

## なぜ Sitebrew なのか

- **当て推量一つではなく、本物の選択肢が三つ。** 同じプロンプトを何度も書き直す代わりに、完成した候補三つを並べて比べます。
- **自分のものになるコード。** 結果は自分のフォルダーに入る Next.js と shadcn/ui のプロジェクトです。ホスト型のビルダーも、囲い込みもありません。
- **作り話をしません。** 電話番号など、伝えていない事実は印の付いた空欄のまま残します。法務ページは確認されるまで印が付いたままです。
- **キーがなくても動きます。** キーがなければプレビューモードで作ります。任意のキーを入れると、実写の写真、確認済みの法務ページ、プレビューリンクが加わります。
- **10 種類のサイト。** ブランド、地域のお店、オンラインショップ、商品詳細、イベントやウェイティングリストのページ、ポートフォリオ、公共機関、SaaS、モバイルアプリ（PWA）、管理ダッシュボードを、韓国語か英語で作ります。
- **動きと 3D。** ヒーローは動かせます。3D オブジェクトのヒーローは画像一枚から始まります（画像 → 3D モデル）。道具がなければ 2.5D 画像に、その次はポスターに切り替わります。
- **必要になればバックエンドも。** 会員登録、決済、メール、分析が必要なときは、Node.js `>=24.13.0` で `compile` から Launch Add-on を組み込めます。

## しくみ

1. **質問する。** `/sitebrew:new` が名前、対象、連絡先、雰囲気を聞きます。わからないことは飛ばせます。
2. **つくる。** 工場が検証済みの部品（ブロック、スタイル軸、レシピ、原型）を組み合わせて候補を三つ作ります。候補ごとに、レイアウト・アクセシビリティ・文章の品質ゲートを通します。
3. **選ぶ。** ボードが候補三つを並べて見せ、その中から一つを選びます。
4. **直す。** `/sitebrew:revise` で、セクション一つ、色、書体、動き、文章一つを変えます。
5. **受け取る。** `/sitebrew:deliver` が選んだサイトを自分のフォルダーへ移し、公開前に埋めるものの一覧を添えます。

## インストール

### 必要なもの

いちばん短い方法はプラグイン（下の 1）です。Claude Code または Codex と Node >=22.12.0 が必要で、API キーは不要です。インストーラーも Node >=22.12.0 で動きます。下表はフルキットと Windows インストーラーに必要なものです。

| 項目 | バージョン | 必須 | Windows でのインストール |
|---|---|---|---|
| Claude Code または Codex | 最新 | どちらか一つ | `winget install Anthropic.ClaudeCode` / `winget install OpenAI.Codex` |
| Node | >=24.13.0 推奨、>=22.12.0 最低 | はい | `winget install OpenJS.NodeJS.LTS` |
| npm | >=11.6.2 | はい | Node と一緒に入ります |
| Git | 最新 | はい | `winget install Git.Git` |
| Chrome | 最新 | いいえ | `winget install Google.Chrome` |

プラグインはリポジトリをクローンせずに `sitebrew@2.2.1` MCP ランタイムを起動します。フルキットには Node >=24.13.0 を推奨し、サーバー出力と Launch Add-on では必須です。PowerShell インストーラーは一般ユーザーとして実行してください。

### 五つの方法から一つを選ぶ

| 方法 | こんなとき |
|---|---|
| 1. プラグイン | おすすめ。Claude Code か Codex でまず Sitebrew を試したいとき |
| 2. AI エージェント | Claude Code か Codex に代わりにインストールしてほしい |
| 3. npm | Node がすでにある |
| 4. npx | Node がすでにあり、npx を使いたい |
| 5. PowerShell | Node と Git の確認も一緒に済む一行がほしい |

プラグインは npm からランタイムを起動します。npm、npx、PowerShell のインストーラーはフルキットも `sitebrew` フォルダーにダウンロードします。どちらの方法もエージェントに案内を頼めます。

#### 1. プラグイン

Claude Code で:

```text
/plugin marketplace add nowwcastle-sudo/sitebrew#v2.2.1
/plugin install sitebrew@sitebrew
```

Codex で:

```powershell
codex plugin marketplace add nowwcastle-sudo/sitebrew --ref v2.2.1
codex plugin add sitebrew@sitebrew
```

#### 2. AI エージェント

下の文を Claude Code か Codex に貼り付けてください。エージェントは、エージェント向けに書いた手順書 [AGENT_INSTALL.md](AGENT_INSTALL.md) に従ってインストールします。

```text
Install Sitebrew for me. Read https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/main/AGENT_INSTALL.md and follow it step by step. Ask me before you install any program, and ask me which agent to use. At the end, show me the last lines of the installer output.
```

インストールが途中で止まったときの終了コードと対処は [AGENT_INSTALL.md](AGENT_INSTALL.md) にあります。

#### 3. npm

```powershell
npm create sitebrew@2.2.1 sitebrew
```

#### 4. npx

```powershell
npx create-sitebrew@2.2.1 sitebrew
```

どちらも同じオプションを使えます。`--dry-run` は何も変えずに計画だけを表示し、`--yes` はすべての質問に「はい」と答え、`--tool` は `claude`、`codex`、`both` から選びます。

#### 5. PowerShell

```powershell
$env:SITEBREW_COMMIT = '86a9320a5bc9eb7043ce079629f945b8cc0d6b8c'; irm https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/86a9320a5bc9eb7043ce079629f945b8cc0d6b8c/get.ps1 | iex; Remove-Item Env:SITEBREW_COMMIT
```

何もインストールせずに、することだけを見るには:

```powershell
$env:SITEBREW_WHATIF = '1'
$env:SITEBREW_COMMIT = '86a9320a5bc9eb7043ce079629f945b8cc0d6b8c'; irm https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/86a9320a5bc9eb7043ce079629f945b8cc0d6b8c/get.ps1 | iex; Remove-Item Env:SITEBREW_COMMIT
Remove-Item Env:SITEBREW_WHATIF
```

## 最初のサイトをつくる

空のフォルダーで Claude Code を開いて、次を実行します。

```text
/sitebrew:new
```

`/sitebrew:new` は動作環境を確認し、候補がそろうと Studio を開きます。編集には `/sitebrew:revise`、コンパイルとデプロイには `/sitebrew:deliver` を使います。Codex では sitebrew new スキルを指定してください。[プラグインの案内](plugins/sitebrew/README.md)も参照できます。

## 開発者向け

リポジトリは三つの領域で構成されています。`packages/sitebrew/` の MCP ランタイムとコンパイラ、`packages/create-sitebrew/` のインストーラー、`plugins/sitebrew/` の Claude Code・Codex プラグインです。デザインとレシピのソースは `registry/factory/` と `references/` にあり、`npm run sync:assets` で `packages/sitebrew/assets/` にまとめます。

```bash
git clone https://github.com/nowwcastle-sudo/sitebrew.git
cd sitebrew
npm test
```

プルリクエストの前に、次のチェックを実行してください。

```bash
npm run check:assets
npm run plugin:test
npm run version:check
node --test ci/*.test.mjs
```

リポジトリ構成は [CLAUDE.md](CLAUDE.md)、コントリビュート手順は [CONTRIBUTING.md](CONTRIBUTING.md) を参照してください。

## コントリビュート

コントリビュートを歓迎します。バグ報告、アイデア、新しいレシピやブロック、翻訳、どれもうれしいです。まず [CONTRIBUTING.md](CONTRIBUTING.md) を読んでください。短い文書です。

## ライセンス

MIT 非商用ライセンス（`MIT-NC`）。個人・教育・研究および非商用目的では無料で利用できます（商用利用・有償ホスティング・商用再配布には事前の書面による許諾が必要です）。[LICENSE](LICENSE) と [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) を見てください。

## リリース履歴

| タグ | 日付 | 変更点 | 記録 |
|---|---|---|---|
| `v2.2.1` | 2027-01-01 | 100ms 未満の高速静的エクスポート（`out/`）、Cloudflare Workers Static Assets デプロイ先（`wrangler.jsonc`）、`<100ms` デザイン候補の自動修復と `.sitebrew/qa-lessons.jsonl` 閉ループ学習・2 行 `craft_remediation`、3 ホスト（Antigravity・Claude Code・Codex Windows PowerShell）ライフサイクルフック、および高密度 AI ネイティブ参照ガイド。 | — |
| `v2.1.0` | 2026-12-28 | エージェントがページ全体を通常のファイルとして設計するか、通常のウェブサイトを渡して Sitebrew に取り込ませることができます。Sitebrew は提供された事実を結び付け、実際のブラウザでページを検査し、デザイナーが加えた文はオーナーが確定するまで待ちます。新しい公開チェック:トップページに連絡先と営業時間があること、介護・専門サービスの問い合わせフォームには同意欄と「予約ではない」旨の注記が必要、接続済みフォームにはプライバシーポリシーのページが必要です。`compile` はどの候補を選んだかを確認します。ほかに KakaoTalk と Naver のボタン、地図リンクと事業者情報、事実のみから作る LocalBusiness データと所有権確認タグ、写真の位置情報の削除、自サイトから配信するフォントが追加されました。インストーラー、プラグイン、静的サイトは Node.js 22.12 で動作します(サーバー出力と Launch Add-on は 24.13)。AI が採点した 72 組のブラインド比較(相手は frontend-design スキルを使う Claude)では、リスクのある作り話は 7 件対 120 件でした(最後の修正前のビルド)。見た目ははっきり上回りませんでした。 | — |
| `v2.0.1` | 2026-12-27 | バージョンごとに npm で一度インストールすると、Node が MCP を直接起動します。各アプリがセッションを管理します。 | — |
| `v2.0.0` | 2026-12-09 | 6 系統のヒーローに対応する純粋な AST レイアウト 22 種。各レシピに WCAG AA 準拠のライト・ダーク配色があり、すぐに切り替えられます。Studio の操作は 5 つに絞り、編集ポップオーバーは選択した要素のそばに開きます。画像がない枠は空のまま示し、キー設定の案内ダイアログからチャットに秘密情報を出さずに設定できます。実ブラウザーの DOM と韓国語組版の検査を拡充し、簡潔なスキルを更新して Gemini・OpenAI・xAI のキーに対応しました。 | — |
| `v1.0.0` | 2026-12-08 | Windows、macOS、Linux でクローン不要の `sitebrew` MCP ランタイム、Sitebrew Studio、七つのデプロイ先、三つのスキル、`optbrew` への引き継ぎ。インストーラーのコミットを固定し、キットのダイジェストを検証します。認証情報の受け渡し範囲を制限し、レシピ画像を三つ追加しました。 | — |
| `v0.2.9` | 2026-11-27 | Toss Payments のテスト専用サブスクリプション組み立てと模擬決済フローを追加。本番決済には未対応で、公式テスト店舗での検証も未完了。 | — |
| `v0.2.8` | 2026-11-24 | メンテナンスリリース。依存関係：リポジトリのルート、ローンチキット、テンプレート、生成物を next 16.4.6（セキュリティ修正版）に更新、ほかに npm のマイナー・パッチ更新 7 件 · web-factory：商品一覧（グリッドカード、ランキング一覧）の価格がページのロケールに従う · palette-lib の関数テストを追加 · CI 修正：e2e-admin のシード preload が Windows で動作し、gitleaks のツリー検査が LF を保つ · v0.2.7 の動作変更の説明を実際の条件に修正 | — |
| `v0.2.7` | 2026-11-13 | セキュリティリリース（daybreak レビュー）。web-factory：子プロセスに秘密の環境変数を渡さない · npm・npx・vercel をシェルなしで信頼できる絶対パスから実行 · ローカルファイルのパスを検査（ネットワークパス・リンク・範囲外） · レジストリ依存をロックの正確な版に固定 · 外部ダウンロードをホスト・サイズ・リダイレクトで制限 · プレビュートンネル起動の競合を修正し QA サーバーをこのコンピューターだけで待ち受け · ロゴとファビコンの SVG を許可リストで検査 · フォームの冪等キーをポートまで渡す · ロゴ関門が隠れた・透明なロゴを拒否し、ブランド色の検査が画像に覆われた色を数えない。ローンチキット：ニュースレターの確認を POST に · 返金と発送の競合 · 解約防止の提案は一度だけ · アップロード先アドレスの再利用を防止 · リクエスト本文を上限までしか読まない · アカウントごとのプッシュ購読に上限 · 登録の応答がメールの登録有無を明かさない — **動作の変更：`verifyEmail` と `existingAccount` のメール送信が両方あるときだけ登録の既定が conceal になり、新しいアカウントはメール確認の前にログインできない（`signUpEnumeration: "reveal"` で無効にできる）**。インストール：PowerShell の行でリリースのコミットを固定でき、動かされたタグを拒否する。依存：next 16.4.5, hono 4.13.16 | — |
| `v0.2.6` | 2026-11-06 | 機能版：3 つの候補を実際のサイトとして並べて比較（`npm run board:direction -- <run> --serve`） · ブリーフのロゴが 3 候補すべてのヘッダーに入り、ロゴがなければ 6 つの案を提案 · 任意のサンプル情報（`--sample-facts`）——全ページにサンプル帯が出て、実際の回答に置き換えるまで `deliver` が止まる · ブランドの最初の色がメインカラーになる · 素材の系統・距離ルール・任意の質問（ポジショニング）で候補同士をより離す · 仕上げレビューのループ · ヘッダーのロゴとブランド色の露出の新しい検査 · プラグインのスキル `new`・`deliver`・`revise` を更新 · web-factory v0.0.16 + launch-factory v0.2.2（内部バージョン） | — |
| `v0.2.5` | 2026-11-02 | パッチ版：管理画面の表が画面の言語とタイムゾーンに従う（`data-table` ブロックの日付・数値・並べ替え・絞り込み候補） · ローンチキットのテンプレートの複製も合わせて更新 · 依存パッケージの更新（@hono/node-server 2.1.3、systeminformation 5.33.16、posthog-js 1.438.21、posthog-node 5.57.2、lucide-react 1.59.0、react-resizable-panels 4.14.8、playwright 1.64.1 と @axe-core/playwright 4.14.0、pglite 0.5.11 と pglite-tools 0.4.11、typescript-eslint 8.72.0） · それ以外のキットとプラグインのスキルは変更なし · web-factory v0.0.16 + launch-factory v0.2.2（内部バージョン） | — |
| `v0.2.4` | 2026-10-26 | パッチ版：依存パッケージの更新のみ · react と react-dom 19.3.1 · @base-ui/react 1.9.0 · @tabler/icons-react 3.49.0 · react-resizable-panels 4.14.6 · drizzle-orm 0.45.4 · posthog-js 1.438.12 と posthog-node 5.55.2 · resend 6.32.1 · react-day-picker 10.0.2 · キットとプラグインのスキルは変更なし · web-factory v0.0.16 + launch-factory v0.2.2（内部バージョン） | — |
| `v0.2.3` | 2026-10-26 | パッチ版：プラグインの 8 つのスキルを見直し、分岐の案内と終了コードの表を明確に · ルールごとに置き場所を 1 つに · セットアップに Node.js がない場合の手順を追加 · インストールガイドに正確なリリースタグの確認と Windows で安全な npm の使い方 · キットが読む場所に合わせたブラウザ確認 · new の引き継ぎをより安全に · deliver のスキップ理由を追加 · web-factory v0.0.16 + launch-factory v0.2.2（内部バージョン）| — |
| `v0.2.2` | 2026-10-25 | スキル監査の反映：doctor スキルが自分でインストールせずセットアップスキルに引き継ぐ · deliver が Vercel のプレビューリンクと一時公開アドレスを区別する · revise に終了コードの表を一つ追加、runbook は章ファイルを章ごとに読む、new はビルド時間を 1 回の測定として表示 · プラグインガイドにセットアップとランブックのスキルを追加 · QA ページから実在の人名を削除 · web-factory v0.0.16 + launch-factory v0.2.2（内部バージョン） | — |
| `v0.2.1` | 2026-10-25 | パッチ版：shadcn 4.22.1 を1か所で厳密に固定（入れ子の zod 公告を解消）· 広告用ページは既定で noindex · 商品一覧に ItemList、イベントのランディングに Event の構造化データ · 共有画像にブランドロゴ · イベント用ブリーフが日時と場所を質問 · レシピ追加の検査がガイド文書どおりに進む · web-factory v0.0.16 + launch-factory v0.2.2（内部バージョン）| — |
| `v0.2.0` | 2026-10-24 | キーなしで mock モードで動くバックエンドモジュール（ショップと韓国決済、予約、通知とプッシュ、レビュー、検索、ストレージ、ニュースレター、自分の依頼、管理画面） · Cloudflare の一時トンネルで作る共有用プレビューリンク · サイトを使うと決めたあとに表示されるオーナー向けガイドとランブック · チャットボットかエージェントかを判別するスキルと、足りないものを入れる新しいセットアップスキル · web-factory v0.0.14 + launch-factory v0.2.0（内部バージョン） | — |
| `v0.1.2` | 2026-10-16 | プラグインディレクトリ審査への対応：doctor がクローンのアドレスを compat.json から読む、プラグイン README にネットワーク呼び出しの表、リリース手順に GitHub リリースの手順を追加、launch キットの lucide-react 1.53.0 | — |
| `v0.1.1` | 2026-10-15 | Claude プラグインディレクトリへの登録準備：改行ルールが `plugins/sitebrew` に及ばないように修正、プラグインアイコン、わかりやすくなった doctor の案内、5 つのインストール方法、AGENT_INSTALL.md と CONTRIBUTING.md | — |
| `v0.1.0` | 2026-10-15 | 最初の公開リリース · web-factory v0.0.13 + launch-factory v0.1.2（内部バージョン） | — |
