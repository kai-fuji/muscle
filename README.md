# 筋トレ・食事記録アプリ v2

v1（muscle-app）の後継として新規に作る版。**v1とは別アプリ**として動かし、データベース（Turso）だけを共有する。
v2 が良くなった時点で利用をこちらへ移行する想定（移行計画は DESIGN.md）。

## v1 との関係

- 既存5テーブル（body_data / nutrition / training / exercises / inbody_data）は v1 と同一スキーマで読み書きするので、v1 のデータがそのまま使える
- v2 の追加は `foods` テーブル（自作食品DB）のみ
- v1 のコード・デプロイには一切手を入れない

## セットアップ

1. このリポジトリを Vercel に接続する（v1とは別のプロジェクト）
2. 環境変数（`TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` は **v1 と同じ値**）:
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
   - `APP_PASSWORD`（画面ログイン用。v2 は認証ありで公開する）
   - `API_TOKEN`（外部AIがAPIで登録するためのトークン）
3. デプロイ後、v1 と同じデータが見えることを確認する

ローカル開発: 環境変数なしで `npm install && npm run dev`（ローカル `muscle.db` で動作）。

## 画面

- ホーム: 最新体重・体重グラフ、今月のサマリー、今日の栄養、種目別TOP5
- 身体: 体重・体脂肪率の記録と履歴
- 栄養: 日次合計の記録。**食品DBから検索→グラム指定→PFC換算→合計に反映**できる
- トレ: トレーニング記録（種目マスター連動）
- 食品DB: 自分専用食品マスター（JAN・栄養素・一括取り込みAPI）
- InBody: 主要項目の記録と履歴
- 種目: 種目マスター管理

## API（v1互換 + 追加）

- `/api/dashboard` `/api/body-data` `/api/nutrition` `/api/training` `/api/exercises` `/api/inbody`
- `/api/foods` `/api/foods/:id` `/api/foods/import`（食品DB）
- 認証: 画面は `APP_PASSWORD` のCookieログイン、APIは `Authorization: Bearer <API_TOKEN>` も可
