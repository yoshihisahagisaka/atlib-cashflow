# atLIB 資金繰り管理ツール

`資金繰り表_Ver2.xlsx`（契約マスタ・月次資金繰り表・日次キャッシュ推移・ダッシュボードの4シート構成）をツール化したWebアプリ。契約マスタをフォームで管理すると、月次予測・ダッシュボード・日次キャッシュ推移が自動計算される。

## セットアップ

```
npm install
cp .env.example .env
# .env を編集: DB_PATH（Googleドライブ同期対象外のローカルパスを指定）, ADMIN_BASIC_AUTH_PASSWORD
npm run migrate
```

⚠️ **DB_PATHは必ずGoogleドライブ同期フォルダの外を指定すること。** 稼働中のSQLiteファイルが同期対象に入ると、ファイルロック競合やコンフリクトコピーの原因になる（`node_modules`をこのプロジェクト内に置けないのも同じ理由）。

### 開発機での注意（重要）

このプロジェクト自体（ソースコード）は `G:\マイドライブ\Dev\cashflow\app` に置くが、`npm install` はこのフォルダの中では失敗する（Googleドライブの仮想ファイルシステムがnpmインストール時の大量の細かいファイル操作と競合するため）。開発作業は **ローカルディスク上のコピー**（例: `C:\Users\<user>\dev\atlib-cashflow`）で行い、`npm install`・`npm run dev`・テスト実行はすべてそちらで行うこと。ソースの変更が完了したら、`robocopy <ローカルコピー> <このフォルダ> /MIR /XD node_modules dist /XF .env *.db *.db-journal *.db-wal *.db-shm` でこのフォルダへ同期する。

## 既存Excelからのデータ移行（初回のみ）

```
npm run import:excel -- "G:\マイドライブ\Dev\cashflow\資金繰り表_Ver2.xlsx" 2026-08
```

`契約マスタ`シートの契約行と開始残高（M52セル）を読み込み、DBへ投入する。ExcelのNo列（external_no）で冪等にupsertするため、何度実行しても安全。

## 起動

```
npm run dev     # 開発用（ts-node、ファイル変更の自動反映なし）
npm run build && npm start   # 本番相当
```

`http://localhost:8090` （既定ポート）。Basic Auth（`.env`のADMIN_BASIC_AUTH_USER/PASSWORD）でアプリ全体が保護される。

## 本番公開（Cloud Run + Google IAP）

社内役員＋招待ゲストが `https://cashflow.atlib.jp` からアクセスできるよう、GCP Cloud Run上でGoogle IAP配下に公開する構成。手順・アーキテクチャの詳細は [docs/運用手順書_デプロイ.md](docs/運用手順書_デプロイ.md) を参照。

- 認証: ローカルはBasic Auth（`AUTH_MODE=basic`、既定）、本番はGoogle IAP（`AUTH_MODE=iap`）— `src/middleware/iapAuth.ts`
- 永続化: Cloud Runはステートレスなため、SQLiteをLitestreamでGCSへ継続レプリケーション（アプリコード変更なし）。Cloud Runは`--min-instances=1 --max-instances=1`固定（SQLiteは複数ライター非対応のため）
- ゲストのアクセス許可/剥奪は`gcloud iap web add-iam-policy-binding`/`remove-iam-policy-binding`で個別のGoogleアカウント単位で行う（都度実行、手順書参照）

## 画面

| ページ | 内容 |
|---|---|
| `/dashboard.html` | KPI・月末残高/月中最低残高の推移グラフ・資金ショート予測・推奨アクション |
| `/contracts.html` | 契約マスタ（入出金の唯一の情報源）のCRUD |
| `/monthly.html` | 月次資金繰り表（12ヶ月の収入・支出・財務収支・月中キャッシュ推移） |
| `/daily.html` | 日次キャッシュ推移（契約マスタから自動生成、日単位で上書き・追加・非表示が可能） |
| `/actuals.html` | 実績入力・予実比較 |
| `/freee-import.html` | freee会計の取引一覧CSVを毎月取り込んで実績を自動反映（下記参照） |
| `/settings.html` | 予測ウィンドウ・開始残高・日次自動生成の引落/入金日ルール |

## freee実績の毎月取り込み

freee会計で「取引」一覧をCSVエクスポート（Shift-JIS）し、`/freee-import.html` からアップロードすると、「勘定科目」別の内訳が中分類（`freee_category_mappings`テーブルで設定）にマッピングされ`monthly_actuals`へ自動反映される。0円の月（＝未発生/未確定）は取り込まない。同じ月を再取込すると上書きされる。「損益レポート」形式も取り込み可能だが、取引ごとの税額内訳が無く税込み実績に変換できないため、「取引」一覧形式を使うこと。

初回は高確度な科目（売上高・給料手当・役員報酬・賞与・役員賞与・外注費・地代家賃・通信費・法定福利費・支払利息）のみ既定でマッピング済み。それ以外（広告宣伝費・保険料・支払手数料等）は業務判断が必要なため意図的に未マッピングのままにしてあり、`/freee-import.html`の下部で中分類を選んで設定する（誤ったカテゴリへ自動的に振り分けないための設計）。CLIから取り込みたい場合は同じロジックを叩くスクリプトは未整備のため、当面はUIから行うこと。

## バックアップ

```
npm run backup
```

DBのスナップショット（`VACUUM INTO`による一貫性のあるコピー）とExcelエクスポートを `cashflow/backups/`（Googleドライブ同期対象）へ出力する。定期的に実行することを推奨。

## テスト

```
npm test
```

`test/goldenImport.test.ts` は実際の `資金繰り表_Ver2.xlsx` を読み込み、計算結果（12ヶ月分の月末残高・月中最低残高・危険判定）が元Excelの値と完全一致することを検証するゴールデン回帰テスト。数式移植ロジック（`src/domain/cashflowContract.ts`）を変更した際は必ず通ること。

## アーキテクチャ

`msp-customer-portal`（同リポジトリの姉妹プロジェクト）の規約を踏襲: `domain/`（純粋な計算ロジック）/ `services/`（リポジトリ層）/ `routes/`（Express Router）の層分け、共有Basic Auth + IPレート制限、`public/*.html`のプレーンHTML+vanilla JS管理画面。DBは `node:sqlite`（Node組込み、ネイティブビルド不要）を使用。
