# Fieldwalk – Multimodal Behavior Mapping

デジタル街歩き・行動記録マップ。スマートフォンのブラウザで GPS、移動ルート、モーションセンサー、写真、動画、音声、メモを記録し、共通の時刻で見返せます。初期言語は日本語、保存先は端末内の IndexedDB です。

公開予定 [GitHub Pages](https://kkodamalab.github.io/fieldwalk/) · [GitHub リポジトリ](https://github.com/kkodamalab/fieldwalk)

## スマートフォンで使う

1. HTTPS のアプリを Safari または Chrome で開き、記録画面でセッション名、参加者 ID、プロジェクト名を入力します。
2. **記録開始**を押し、使うセンサーと位置情報を許可します。カメラとマイクは各メディア操作で許可を求めます。拒否された機能があっても、利用可能な項目は記録できます。
3. **写真**でカメラを開くかファイルを選びます。動画はカメラプレビューで撮影開始、録音はマイクを開いて開始します。終了後、プレビューとコメント等を確認して保存します。**メモ**はタイトル、本文、タグ、カテゴリを入力できます。
4. **一時停止**で GPS とセンサーを停止し、**記録再開**で再開します。画面下部のナビゲーションから地図などに移動しても、記録中の取得は継続します。
5. **記録終了・保存**を押します。保存済みからセッションを開き、タイムラインのイベントやグラフを選びます。リプレイ速度は 0.5〜10 倍です。投稿一覧から位置未設定の投稿を開き、**地図で位置指定**で位置を設定できます。
6. **データ出力**から CSV、JSON、GPX、KML、GeoJSON、ZIP を選びます。各グラフは PNG を保存できます。KML は Google My Maps へ読み込めます。

**デモを試す**を押すと架空の 3 名を表示します。主セッションは約 30 分で、写真 5 件、動画 2 件、音声 3 件、メモ 3 件を含みます。写真は生成画像、動画はその画像のアニメーション、音声は合成信号です。デモは独立したデータセットで、端末内の実測セッションとクラウドには入りません。デモの再インポートも拒否します。

## Google Drive 連携

1. [Google Cloud Console](https://console.cloud.google.com/) でプロジェクトを作成し、[Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) を有効化します。
2. Google Auth Platform で同意画面を設定します。外部向けアプリをテスト公開する場合は、Audience で利用する Google アカウントをテストユーザーに追加します。
3. Clients で **Web application** の OAuth Client ID を作成します。承認済み JavaScript 生成元に `https://kkodamalab.github.io` を登録します。クラウドプレビュー等で使う場合は設定画面に表示された生成元も追加します。このトークン方式ではリダイレクト URI を使用しません。
4. 設定の Google Drive 欄に Client ID のみ入力し、Google に接続します。認証スコープは `drive.file` です。クライアントシークレット、アクセストークンは設定値として保存しません。トークンはページ内メモリのみです。
5. 初期保存先は `root` です。別の保存先では、アプリにアクセス権があり、他者に共有されていないフォルダ ID を指定できます。アップロード・再試行、任意の Google アカウントへの閲覧権限付与、共有解除、ゴミ箱への移動は設定画面から行います。
6. 保存経路は `Fieldwalk/Project_Name/Participant_ID/Session_ID/` です。CSV、JSON、GPX、KML、GeoJSON、`photos/`、`videos/`、`audio/`、`notes/` を必要に応じて作成します。再試行は同じアプリ内識別子のファイルを更新します。自動アップロードは Google 認証・オンライン・設定 ON が揃う場合に実行します。

Drive の共有は Drive 側の権限で管理されます。共同プロジェクトへ投稿した際は非公開 Supabase Storage に別コピーを作ります。端末からの削除、Drive のごみ箱、共同プロジェクトの削除はそれぞれの画面で操作します。

## 共同プロジェクトと Supabase

1. [Supabase Dashboard](https://supabase.com/dashboard) で新規プロジェクトを作成し、SQL Editor で [supabase/schema.sql](supabase/schema.sql) を新規 DB に適用します。
2. Authentication の Email プロバイダーを有効にし、Site URL と許可済み URL にアプリの URL を設定します。メールアドレス確認を有効にする場合は、登録者が確認メールを開いた後、アプリでログインします。
3. Project Settings / API Keys からプロジェクト URL と `sb_publishable_…` キーを取得し、アプリ設定に入力します。サービスロールキーやシークレットキーは使用しません。
4. 管理者が共同プロジェクトを作り、招待リンクを共有します。参加者はログインして参加申請します。管理者が viewer または editor に変更した後、共同マップを閲覧できます。editor は自分の記録を投稿・削除できます。admin は参加者の色、権限、共有データを管理できます。
5. 共有画面で約 100 m に丸めた位置と写真の EXIF 除去を選べます。初期値は両方有効です。共有データの位置丸めには、生 GPS とイベント内位置の除外を含みます。時刻、行動データ、コメント、写真の内容などにも識別情報が含まれ得ます。

| DB | 内容とアクセス |
|---|---|
| `field_projects` | プロジェクトと招待コード。承認済みメンバーが名称を閲覧。コードは admin 専用 RPC。 |
| `field_members` | `pending`、`viewer`、`editor`、`admin`。色と表示名を管理。参加申請のみでは記録権限なし。 |
| `field_records` | 投稿済み共有セッション JSON。RLS でプロジェクトを分離。共有完了前のレコードは投稿者と admin が管理。 |
| 非公開 `fieldwalk` バケット | `project-id/record-id/object-id`。レコードとプロジェクト権限を評価する Storage RLS と、90 秒署名 URL を使用。 |

共有解除後に、すでに保存されたコピーや発行済み署名 URL の有効期限内の利用が残ることがあります。実運用前には新規 Supabase プロジェクトで、未認証、申請中、閲覧者、編集者、管理者、別プロジェクトの各ロールを検証してください。

## データ形式と計算

| ファイル | 内容 |
|---|---|
| `session.json` | セッションの設定、端末の user agent、アルゴリズムバージョン、測位とセンサーの配列、投稿メタデータ、要約 |
| `gps_raw.csv` | 生の測位時刻・経過秒・緯度・経度・高度・精度・高度精度・方向・速度 |
| `gps_processed.csv` | 採用点、平滑化速度、累積距離、移動・停止秒、欠損フラグ |
| `sensor.csv` | 加速度、重力込み加速度、角速度、端末姿勢、推定歩数、ケイデンス、推定 Hz |
| `events.csv` / `media.csv` | 記録イベントとメディアの開始・終了、位置ソース、タイムスタンプ |
| `summary.csv` | 距離、移動・停止時間、歩数、投稿数など |
| `route.gpx` / `route.kml` / `route.geojson` | 欠損で分割されたルート。KML と GeoJSON は投稿地点も格納 |
| ZIP | 上記のファイルと端末内のメディア。アプリが出力した非圧縮 ZIP の再インポートに対応 |

ISO 8601 は UTC、経過秒はセッション開始からの実時間（休止を含む）です。取得不能な測位値は JSON で null、CSV では空欄です。EXIF の時差オフセットがない場合、撮影時刻は端末のタイムゾーン解釈に依存します。JSON 単体は投稿メタデータを格納し、バイナリは ZIP に入ります。

距離は Haversine で計算し、精度閾値や異常ジャンプ（15 m/s 超）を処理後ルートから除外します。距離が測位の揺れの範囲にある場合は累積に加えません。速度には端末報告値を優先し、欠ける場合は採用点間の時間差と距離を使います。後方の設定時間窓で速度を平均し、停止に分類された区間の距離を除外します。長時間の測位欠損、休止・復帰後は接続を破線表示し、集計・交換用のルートセグメントを分離します。

歩数は 3 軸の合成値から推定します。重力込み値には時刻差に基づく低域推定を引き、信号を平滑化後、ピーク閾値と最短間隔を適用します。ケイデンスは設定時間窓に入ったピーク数から求めます。持ち方・歩容・端末によって精度が変わるため、初期閾値は暫定値です。

## 制約と実機テスト

- Safari・Chrome はバックグラウンドや画面消灯で測位、センサー、メディアを中断することがあります。Wake Lock の有無や権限はブラウザに依存し、PWA にしても背景計測は保証されません。
- オフラインでは一度オンラインで読み込んだアプリを再表示できます。背景地図と場所検索には接続が必要です。ブラウザのサイトデータ削除で記録が失われるため、必要に応じて ZIP を作成してください。
- 背景地図と検索は OSM サービスを参照します。検索は利用者が実行したときだけ行います。検索語・閲覧タイルの取得先には [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) と [OSM tile server](https://operations.osmfoundation.org/policies/tiles/) の利用条件が適用されます。
- 複数タブで同時に記録すると、復元対象や端末資源が競合する可能性があります。長時間のセッションや大きな動画は書き込み容量とメモリを消費します。
- iPhone Safari で HTTPS のアプリを開き、開始ボタンから位置情報・モーションを許可します。屋外で 2〜3 分歩き、GPS 更新、推定歩数、精度円を確認します。写真の前後カメラ、動画、録音の一時停止、メモを試し、地図画面への切替後も記録が進むことを確認します。数秒間ロックして復帰し、欠損表示を確認します。終了後、再読込して ZIP をダウンロードし、ファイルを再インポートします。Android Chrome でも同じ手順を確認します。
- 共同プロジェクトの実サービスでの権限検証、大きな記録への対応、複数タブ制御、実機による歩数パラメータ校正は今後の課題です。

## Codex Cloud での実行と公開

```sh
npm ci
npm run typecheck
npm test
npm run build
python -m pip install -r test/requirements.txt
python -m playwright install chromium
npm run test:e2e
npm run preview
```

クラウド環境に Chromium がある場合は、`CHROMIUM_PATH=/usr/bin/chromium npm run test:e2e` で指定できます。開発およびプレビューは `/fieldwalk/` を開きます。GitHub の **Settings → Pages → Build and deployment → Source** を **GitHub Actions** にすると、main の push で型チェック、ビルド、テストの後に Pages へ公開します。

[既存のデジタル街歩きマップ](https://github.com/kkodamalab/digital-town-walk-map) で Vite、OpenStreetMap、手動検索の間隔制御・キャッシュ、EXIF、Supabase 公開可能キーの設計を確認しました。Fieldwalk では検索の正規化・レート制御・キャッシュの方式を転用し、EXIF 用に同じ exifr を採用しました。地図レンダラーと記録・分析・保存スキーマは新規実装です。

### スマートフォンから GitHub を準備する

1. [リポジトリ作成](https://github.com/new) を開き、Owner に `kkodamalab`、Repository name に `fieldwalk`、公開範囲に **Public** を選びます。Codex から既存コミットを push する場合は、README テンプレートの追加を外して空のリポジトリを作成します。
2. [GitHub のインストール設定](https://github.com/settings/installations) で Codex 用の GitHub App を開き、アクセス対象を限定している場合は `fieldwalk` を追加します。作成したリポジトリの URL を Codex に伝えれば、Codex Cloud から push を再試行できます。
3. [Pages 設定](https://github.com/kkodamalab/fieldwalk/settings/pages) で **GitHub Actions** を選択します。main を push 済みの場合は [Actions](https://github.com/kkodamalab/fieldwalk/actions) で **Check and deploy Fieldwalk → Run workflow** を実行します。
4. 緑の完了を確認し、[公開アプリ](https://kkodamalab.github.io/fieldwalk/) のデモと記録画面を開きます。その後、[新しいリリース](https://github.com/kkodamalab/fieldwalk/releases/new) のタグに `v0.1.0`、対象に公開済みの main コミットを選び、リリースを発行します。
