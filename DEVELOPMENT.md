# EasyRailCad 開発・検証ノート

自作部品の登録画面の統合は `npm test`（18件）、`npm run build`、`node .check/rail-form.mjs` で確認しました。Windows版ヘッドレスChromeで、自作曲線のフォーム作成と詳細画面からの再保存、作図ツールバーからの家具登録、両方が同じIndexedDBのマイライブラリに入ることを確認しました。

開発環境と検証の記録、および詳しい操作手順です。一般向けの概要と使い方は [README](README.md) を参照してください。実装にはVanilla TypeScript、Vite、Canvas 2D、IndexedDBを使用します。

## 開発・静的配信

### Dockerで開発・デバッグ

Docker DesktopをLinuxコンテナモードで起動し、このディレクトリで実行します。Compose Watchを使い、ソースを保存するとコンテナ内のViteに反映されます。依存関係はイメージ内で `npm ci` により導入します。 [Docker Compose Watch](https://docs.docker.com/compose/how-tos/file-watch/)

```sh
docker compose up --build --watch cad
```

ブラウザで <http://localhost:5173> を開き、コンソールやソースを開発者ツールで確認できます。起動中のテストは別ターミナルから `docker compose exec cad npm test` で実行します。

Service Worker、オフライン起動、PDF生成を本番ビルドで確認するときは、別ポートでプレビューを起動します。

```sh
docker compose --profile pwa up --build preview
```

プレビューは <http://localhost:4173> で開けます。開発とプレビューではポートが異なるため、IndexedDBとService Workerの保存領域も分かれます。停止は Ctrl+C または `docker compose down` です。

### ローカルのNode.jsで開発

Node.js 22.18 以上を使用します。

```sh
npm install
npm run dev
npm test
npm run build
npm run preview
```

配布時は `dist/` の内容を HTTPS の静的ホスティングに配置します。サブパス配信に対応するよう相対URLを使用しています。PWAの準備状態は画面下部に表示されます。作図データとマイライブラリはJSONで書き出せます。復旧データとマイライブラリのブラウザ内保存にはIndexedDBを使います。

## 部屋・家具を作図する

上部の「作図」を選ぶと、線分・ポリライン・長方形・円・円弧・文字・寸法・測定のツールが表示されます。長方形などの図形ツールを選ぶと、右のプロパティに位置・寸法が表示されます。数値を入力して「作図」を押すか、キャンバスで点を指定します。作図済みの図形を選ぶと、同じパネルで位置・寸法・角度を直して「適用」できます。図形を選んで「基準点から移動」を使うと、基準点と移動先をクリックして移動できます。

図形を選択し、上部の「部品登録」で名前・カテゴリ・基準点を指定すると、マイライブラリに保存できます。配置済みの一般部品をさらに編集する場合は「図形に分解」を使います。図面や部品のJSONは、端末間での移行やバックアップに使えます。

## レールを接続する

上部ツールバーは機能別に並んでいます。アイコンにポインターを合わせるか、Tabでフォーカスすると操作名を確認できます。スマートフォン幅ではツールバーを横にスクロールできます。

左右のパネルも同じアイコンを使います。右側のレイヤー一覧では、目のアイコンで表示を、鍵のアイコンで編集ロックを切り替えられます。

部品パネルの「標準部品」で、カテゴリを開くか型番を検索し、プレビュー行をクリックします。既設レールの未接続端へポインターを近づけると、接続元端点が同位置に移動し、外向き接線が反対向きになるように回転します。候補は四角いマーカーとステータスで確認できます。クリックまたは「確定」で配置します。タッチではタップで候補を合わせてから「確定」を押します。

「標準部品」の「レイアウトボード・机」から、レイアウトボード（600 × 900 mm）、コンビネーションボードA（600 × 300 mm）、汎用の長机を配置できます。配置の基準点は左下の角です。対応するレイヤーが表示中でロック解除済みの場合は、ボードは「レイアウトボード」、長机は「家具」のレイヤーを優先します。

ツールバーの「距離測定」は2点間の距離、X・Y方向の差、水平からの角度を表示します。「角度測定」は始点・頂点・終点の順に選び、頂点の角度を表示します。レールの中心線、図形の辺や円弧、端点などにスナップできます。スナップ候補のないところは任意の位置を指定できます。測定結果は次の測定や Esc まで表示され、図面には追加されません。

距離測定の「直角補助」を有効にすると、始点が線分や円弧にスナップしていればその位置の接線に垂直な方向へ測定します。始点が任意点の場合は水平・垂直に切り替わります。垂線と他の図形の交点もスナップ候補になります。

上部の「レール」を選ぶか、ライブラリでレールを選択すると、専用の作図ツールが隠れ、レール配置の操作に戻ります。

分岐器では、支線端にカーソルを寄せると接続候補が支線側に切り替わり、カーブが支線端の接線方向に自動回転します。カーブの反対側をつなぐには Tab またはプロパティの「接続元切替」を使います。近接する接続先を手動で指定するには Shift+Tab または「接続先切替」を使います。「未接続端点」を有効にすると、接続できる位置を確認できます。閉路を合わせるときは、近くにある次端の距離・角度の残差が表示されます。

カーブを反対向きに配置するには、配置中にツールバーの「向き切替」または R を使います。同じ経路の反対端を使い、接続先端点を保ったまま曲がる方向を切り替えます。自由配置中も使用できます。

ツールバーの「線路チェック」をオンにすると、表示中のレールの未接続端点が小さな丸で表示されます。接続規格と軌間が合い、距離が5 mm以内かつ接線の差が正対から15°以内の未接続ペアは、三角マークと「要確認」の件数で区別されます。行き止まりなどの開放端は未接続として数えます。チェックは表示のみで、作図や配置を続けられます。

線路チェックの候補が互いに一つで、既存の通行経路と接続をたどって閉路を作れる端同士は、位置や角度の差を「閉路残差」として表示します。キャンバスの水色の印が残差の位置を示します。候補の検索範囲は通常の未接続チェックと共通です。この表示で端点座標や接続記録は変更しません。

平行な線路の端を揃えるには「整列ガイド」を有効にします。既設部品の端点や基準点の真上・真下に近づけるとX座標を、真横に近づけるとY座標を揃えます。補助線が出た位置で確定すると、揃えた座標で配置されます。残る方向の間隔はステータスにmmで表示されます。接続スナップが可能な位置では接続が優先されます。

配置済みの机・ボード・一般図形も、「スナップ」がオンの状態でドラッグするか「基準点から移動」を使うと、近くの角や平行な辺に揃えられます。角にはマーカー、辺にはガイドが表示され、その位置で移動が確定します。作図モードでは、長机やボードを内側から選択してドラッグできます。

規格幅が確認できたレールは、中心線に沿った幅を表示します。幅が未確認の部品は模式表示です。バラストの着脱や付属物を含む詳細な外形は別途確認が必要です。

Escで部品の配置をキャンセルし、一覧と図面の選択を解除できます。

### TOMIX標準データ

[製品定義](data/rails/tomix.json)には、公式の規格図2ページと製品情報を参照した132定義を収録しています。追加した28定義には、端数PCレール、C541-7.5-PC、ワイドトラム、C605-10-WP A/B、Y字ポイント、交差・センサーレールなどがあります。2026年12月発売予定の留置線セットに含まれるポイント分岐用S140-WP・S280-WPも個別に配置できます。定義には資料名とページ、または公式製品ページのURLと寸法根拠を記録しています。 [トミックスレール規格](https://www.tomytec.co.jp/tomix/nyumon/tomixrail/img/tomixrail_standard.pdf) · [品番1098](https://www.tomytec.co.jp/tomix/products/n/1098.html) · [品番1199](https://www.tomytec.co.jp/tomix/products/n/1199.html) · [品番91018](https://www.tomytec.co.jp/tomix/products/n/91018.html)

確認した幅は中心線に沿った外形幅として、一覧・配置プレビュー・図面・PDF/SVGに共通で使用します。標準単線は18.5 mm、ワイドPCは着脱式バラストを装着した状態で37 mmです。軌間と複線中心間隔は別の寸法として保持します。保存済み図面では配置時点の定義を読み込みます。外形幅を持たない旧定義は引き続き模式表示です。 [標準レールの寸法](https://www.tomytec.co.jp/tomix/nyumon/tomixrail.html) · [ワイドPCレールの道床幅](https://www.tomytec.co.jp/tomix/report/n/nj_127.htm)

品番1193の製品概要には半径514 mm、特徴欄には541 mmと記載されています。C541-15-PCは規格図、型番、特徴欄に従いR541 mmを採用しています。バラストを取り外した形、ワイドトラムの一部や橋梁・複線道床の外形、可変レール、車止め、ダブルスリップ、ダブルクロス、三方・曲線ポイントは、外形・経路の確認やデータ形式の拡張が必要です。原資料PDFは配布資産に含まれません。 [品番1193の製品情報](https://www.tomytec.co.jp/tomix/products/n/1193.html)

## 出力

「出力」でPDF、SVG、部品表CSVを選択できます。PDFの初期設定では余白内に図面を収め、用紙の縦・横を自動で選びます。指定縮尺で収まらない場合は「用紙に合わせる」で自動縮尺に切り替えられます。PDFはモデル座標を用紙上のポイントへ変換し、曲線をベクターで出力します。印刷では「実際のサイズ」または「100%」を選択してください。

ツールバーの「継ぎ目」で、接続済みのレール境界を表示・非表示にできます。PDF・SVGは出力画面の「レールの継ぎ目」で個別に指定できます。出力では道床、枕木、左右のレールをベクターで描き、型番を各レールのそばに表示します。型番は「レールの型番」で切り替えられます。家具や建物の輪郭は線路と重なった部分でも表示されます。道床は軌間に基づく模式表示です。「部品表」では型番ごとの使用数と合計を表示し、同じ集計をCSVで保存できます。

ツールバーの「文字」で配置位置をクリックし、内容、字高、角度を入力します。配置済みの文字を選ぶとプロパティの「文字を編集」から修正できます。日本語を含むPDFでは、使用文字を収録した埋め込み可能な静的・単体TrueTypeフォント（.ttf）を選択してください。選択したフォントはPDF生成時に端末内で読み込み、PDFに埋め込みます。

## Phase別の検証記録

| Phase | 現状 |
| --- | --- |
| 0 | Node.js 26.15.0、npm 11.21.3、Vite 7.2.2 で開発サーバーの起動と strict 型検査を含む本番ビルドが成功。 |
| 1 | 基本図形、選択、編集、レイヤー、履歴を実装。ズーム時のモデル座標をテスト。一般図形の寸法編集とスナップの組合せには未対応のケースがある。 |
| 2 | TOMIX 104定義と架空レール3定義を追加。型番・経路の整合性、接続、曲線の閉路、候補の保持と確定を自動テスト。実物での接続は未検証。 |
| 3–4 | 自作部品、JSON移行、接続、復旧を実装。ユーザー部品のスナップショットはライブラリから独立して再読込できることを自動テスト。IndexedDBの容量不足・複数タブは未検証。 |
| 5 | PDF・SVG・CSV出力を実装。PDFの用紙寸法と100 mm線分の1:1・1:2、曲線近似誤差、SVGのmm寸法、CSV数量を自動検証。埋め込みフォントによる日本語をWindows PDFレンダラーと `pdftotext -enc UTF-8` で確認。グリッド出力は未実装、実印刷は未検証。 |
| 6 | Manifest、Service Worker、タッチ操作を実装。Viteの本番成果物をルートと `/easylitecad/` で配信し、Windows版ヘッドレスChromeでS140を2本接続してJSON生成、オフライン再読込、作図、PDF生成を確認。ダウンロードは生成したBlobを検査。キャッシュ更新、タッチ実機、1000個配置時の操作性能は未検証。 |

初回の本番ビルドでは、配布ファイルは7件、合計130,958バイトでした。Viteの計測では初期JSとCSSがgzip合計約25.45 kB、遅延読み込みのPDFモジュールがgzip約3.11 kBでした。

開発サーバーには `npm run dev -- --host 127.0.0.1 --port 4196 --strictPort` を使用しました。本番プレビューは `npm run preview -- --host 127.0.0.1 --port 4197 --strictPort` と `npm run preview -- --host 127.0.0.1 --port 4199 --strictPort --base /easylitecad/` で起動し、`node .check/smoke-vite.mjs` と `node .check/smoke-vite-subpath.mjs` で確認しました。原資料の除外は `git check-ignore -v tomixrail_standard.pdf references/tomixrail_standard.pdf` で確認済みです。`.check/` は検証用の一時ディレクトリです。

Docker構成は `docker compose config --quiet` と `docker compose --profile pwa config --quiet` が成功しました。この実行環境ではDocker Engineの名前付きパイプへのアクセスが拒否されるため、イメージのビルドとコンテナ起動は未確認です。

レール一覧と整列ガイドの変更後に `npm test`（8件）、`npm run build`、`docker compose config --quiet` を実行しました。Windows版ヘッドレスChromeでは `node .check/library-final.mjs` でカテゴリ切替、一覧プレビュー、直線レール2本を同じX座標で配置してJSONに保存できることを確認しました。

分岐端への接続スナップの変更後は `npm test`（9件）、`npm run build` が成功しました。Windows版ヘッドレスChromeで `node .check/turnout-snap.mjs` を実行し、N-PR541-15(F) の直線端から支線端へ候補を切り替え、C541-15(F) を345°に自動回転して接続関係をJSONに保存できることを確認しました。

Escによる選択解除は `npm test`、`npm run build`、Windows版ヘッドレスChromeでの `node .check/escape-test.mjs` で確認しました。

白基調のパネル、ツールバーのアイコン、曲線レールの向き切替は、`npm test`、`npm run build`、Windows版ヘッドレスChromeでの `node .check/reverse-ui.mjs` で確認しました。Chromeでは、接続先Cを保持してC541-15(F)のB端で保存できること、Rでも切り替わること、自由配置でも反対向きになることを確認しました。

PDFの自動縮尺、継ぎ目、部品表、文字の配置・編集は、`npm test`（11件）、`npm run build`、Windows版ヘッドレスChromeでの `node .check/pdf-parts-text.mjs` で確認しました。

日本語注記を含む図面を `node .check/annotation-pdf2.mjs` でブラウザからPDFに出力し、`pdftotext -enc UTF-8 .check/annotated-layout.pdf .check/annotated-layout.txt` で文字を確認しました。出力する文字を収録したフォントを選択する必要があります。

レールと家具の詳細出力は `npm test`（12件）、`npm run build`、`node .check/printed-track-final.mjs` で確認しました。Windows版ヘッドレスChromeで直線と曲線、家具の輪郭を含むPDF・SVGを生成し、`pdftotext -enc UTF-8 .check/printed-track.pdf .check/printed-track.txt` でレール型番を確認しました。

ツールバーの変更後に `npm test`（12件）、`npm run build`、`node .check/cad-toolbar.mjs` を実行しました。Windows版ヘッドレスChromeで、デスクトップ幅の40 pxボタン、390 px幅の44 pxボタンと横スクロール、出力・文字・パネルの操作を確認しました。

左右パネルの変更後に `npm test`（12件）、`npm run build`、`node .check/side-panels.mjs` を実行しました。Windows版ヘッドレスChromeでライブラリの切替と部品詳細、部品の複製、レイヤーの表示・ロック、切替後のキーボードフォーカスを確認しました。

EasyRailCadへの名称変更後に `npm test`（12件）と `npm run build` を実行し、配布用HTMLとPWAのマニフェストに新名称が反映されていることを確認しました。

「作図」モードの追加後に `npm test`（13件）、`npm run build`、`node .check/draft-workspace-verified.mjs` を実行しました。Windows版ヘッドレスChromeで、長方形の寸法入力と変更、基準点からの移動、作図した部品の登録・再配置・分解、再読込後のライブラリ復元、クリックによる円弧作図、レール配置モードへの復帰と端点接続を確認しました。

プロパティ内の寸法入力は `npm test`（14件）、`npm run build`、`node .check/inline-properties-final.mjs` で確認しました。Windows版ヘッドレスChromeで、数値からの作図、閉じた図形内のクリック選択、寸法と角度の変更、円の中心の指定、文字入力、レールの数値入力ダイアログを確認しました。

線路チェックの追加後に `npm test`（15件）、`npm run build`、`node .check/track-check-final.mjs` を実行しました。Windows版ヘッドレスChromeで、2 mmの隙間が「要確認」になること、接続時に通常の開放端だけが残ること、Undoと表示切替に追従することを確認しました。

配置プレビューは `node .check/placement-perf-baseline.mjs` と `node .check/placement-perf-after.mjs after` で変更前後を測定しました。Windows版ヘッドレスChrome、1700 × 950 px、DPR 1、レール1000本で、60フレームに360件のポインター移動を送ると、Canvasのストローク呼び出しは180,360回から180回に減りました。変更後、配置済みレールを描き直さずにプレビューを更新できました。入力イベント6件を送る処理の95パーセンタイルは4.4 msから0.2 msでした。実フレームレート、パン、選択時の操作性能は未測定です。`npm test`（16件）、`npm run build`、`node .check/track-check-overlay.mjs` も成功しました。

選択済みの部品をドラッグで移動できるようにし、`npm test`（16件）、`npm run build`、`node .check/drag-selection-release.mjs`、`node .check/placement-after-drag.mjs after` を実行しました。Windows版ヘッドレスChromeで、文字とレールの移動、範囲選択、選択したレール間の接続保持、Undo、Esc、1000本配置時のプレビュー描画を確認しました。

接続済みレールが一式で移動する変更後に `npm test`（17件）、`npm run build`、`node .check/drag-connected-final.mjs` を実行しました。Windows版ヘッドレスChromeで、1本の選択から接続済みの2本をドラッグおよび数値回転して接続が保たれること、接続先をロックすると移動が止まること、Undoと文字移動を確認しました。

曲線レールの開放端の描画修正後、Windowsで `npm.cmd test`（18件）と `npm.cmd run build` を実行しました。ヘッドレスChromeで `node .check/rail-ends.mjs fixed` を実行し、曲線レールと左右の分岐器の円弧部分について、両端・8段階のズーム・3通りの回転角・3通りのデバイスピクセル比、計432条件で道床端のはみ出しがないことを画素比較で確認しました。`node .check/rail-ends-ui.mjs` で分岐側への接続・図面保存・ホイールによる拡大縮小も確認しました。他ブラウザとDocker上での再確認は未実施です。

配置済みレールの移動スナップ追加後、Windowsで `npm.cmd test`（19件）と `npm.cmd run build` を実行しました。ヘッドレスChromeで `node .check/move-snap.mjs` と `node .check/drag-connected-final.mjs` を実行し、ドラッグと基準点からの移動、接続マーカー、接続済みレール一式の回転、既存接続と新しい接続のJSON保存、スナップ無効、Esc、Undo/Redo、ロック済み接続先の保護を確認しました。他ブラウザと実機タッチ操作は未検証です。

閉路残差の判定を既存の通行経路に統一した後、Windowsで `npm.cmd test`（20件）と `npm.cmd run build` を実行しました。自動テストで閉路の残差が大きい場合、別経路の場合、相手が一意に決まらない場合を確認しました。ヘッドレスChromeで `node .check/turnout-closure.mjs` を実行し、`test_data/` の再現図面で右の分岐器と S72.5(F) の間に閉路残差 0.144 mm / 0.000° と水色の印が出ること、未接続として数える端が2端になること、保存データが読込前と一致することを確認しました。他ブラウザは未検証です。

標準家具の追加後、Windowsで `npm.cmd test`（21件）と `npm.cmd run build` を実行しました。ヘッドレスChromeでは `node .check/standard-furniture.mjs` を実行し、長机3種のプレビュー、家具レイヤーへの数値配置と回転、図面JSON保存、お気に入り、マイライブラリへの複製を確認しました。他ブラウザと実機タッチ操作は未検証です。

測定機能の変更後、Windowsで `npm.cmd test`（22件）と `npm.cmd run build` を実行しました。ヘッドレスChromeの `node .check/measure-rail.mjs` では、レール画面での2点測定、斜めのレールから垂直に引いた測定線と別の図形との交点スナップ、任意点からの直角補助、3点と数値入力での角度測定、Escと作図モードでの表示を確認しました。他ブラウザと実機タッチ操作は未検証です。

TOMIXライブラリの更新後、Windowsで `npm.cmd test`（24件）と `npm.cmd run build` を実行しました。ヘッドレスChromeの `node .check/tomix-catalog.mjs` で新型番の検索、18.5 mmと37 mmのキャンバス表示、図面JSON保存、1:1 PDFとSVGを確認しました。`node .check/tomix-catalog-offline.mjs` では `/EasyRailCad/` で本番ビルドを起動し、オフライン再読込後に新型番を検索できることを確認しました。原資料PDFのGit除外と `dist/` への非混入を確認済みです。実測と他ブラウザは未検証です。

レイアウトボード2種の追加後、Windowsで `npm.cmd test`（24件）と `npm.cmd run build` を実行しました。ヘッドレスChromeの `node .check/layout-boards.mjs` で改名したカテゴリ、ボード2種と長机3種のプレビュー、既定レイヤーでの配置、正しい外形寸法のJSON保存を確認しました。他ブラウザは未検証です。

配置済み図形の移動スナップ追加後、Windowsで `npm.cmd test`（25件）と `npm.cmd run build` を実行しました。ヘッドレスChromeの `node .check/furniture-alignment.mjs` で長机の内側からのドラッグと基準点からの移動、ボードの辺へのスナップ、ガイド、Undo、スナップ無効時の自由移動を確認しました。`node .check/drag-connected-final.mjs` では既存のレール接続を保った移動を確認しました。他ブラウザと実機タッチ操作は未検証です。

## 高架と橋脚

- [PC勾配橋脚 3234](https://www.tomytec.co.jp/tomix/products/n/3234.html)のP1〜P10は本体10〜55 mmで5 mm刻み。[TOMIX公式レイアウターの高架橋解説](https://layouter.tomytec.co.jp/manual/startup/tuto3/index.html)に従い、継ぎ目に橋脚を置き、カップリング3 mmを加えた13〜58 mmを取付面として扱う。
- 水平用は [P4 3236](https://www.tomytec.co.jp/tomix/products/n/3236.html) と [P10 3235](https://www.tomytec.co.jp/tomix/products/n/3235.html) を選べる。地上からの立ち上がりに使う [ステップ 3020](https://www.tomytec.co.jp/tomix/products/n/3020.html) は寸法未確認のため形状を作っていない。複線は高さを手入力でき、ビームなど別の取付部品は手配時に確認する。
- 高さと橋脚IDは図面JSONの配置ごとに保存する。従来の図面は高さ0 mmで開く。平面図の線路位置は維持し、Canvasに高架・勾配と橋脚番号を表示する。交差の判定は中心線と取付面の高さを基準とする。PDF・SVGの高架色と橋脚番号、橋桁・車両のクリアランス判定は未実装。
- Windowsで `npm test`（27件）、`npm run build`、Viteを起動したChromeで図面読込、連番配置、高さ差表示、JSON保存、Undoを確認。実物での組み立て、タッチ端末とSafari・Firefoxでの今回の機能確認は未実施。
- 目標高さによる自動配置は `npm.cmd test`（27件）、`npm.cmd run build`、Windows版Chromeで確認。P2に達した先が水平になること、距離が足りない場合に不足本数が表示されること、保存とUndoを検証した。

### 高架レールの標準部品

- [TOMIXレール規格図 p.1](https://www.tomytec.co.jp/tomix/nyumon/tomixrail/img/tomixrail_standard.pdf#page=1) と [複線立体交差セット 91074](https://www.tomytec.co.jp/tomix/products/n/91074.html) に基づき、複線トラス鉄橋3051〜3053と複線コンクリート橋3226を長さ280 mm、複線曲弦大トラス鉄橋3221・3222を長さ560 mmで登録。標準複線中心間隔37 mmを用いる。橋桁の外形寸法は未確認で、図面は軌道中心線を基準とした模式表示。
- 高架橋付PC曲線 [HC391-45-PC(F)](https://www.tomytec.co.jp/tomix/products/n/1875.html) と [HC541-15-PC(F)](https://www.tomytec.co.jp/tomix/products/n/1876.html) を追加。DS・DC系は「複線（高架対応）」から選択できる。
- Windowsで `npm.cmd test`（28件）、`npm.cmd run build`、Chromeで3カテゴリの表示、複線橋6種のプレビュー、3051の配置とJSON保存を確認。現物の組み立てと他ブラウザ・タッチ端末は未検証。
- 複線橋6種の平面表示では、描画用の床版・側桁を追加し、トラス鉄橋には斜材の模様を描く。部品一覧、配置プレビュー、作図画面、PDF・SVGで共通の幾何を使用する。模様と橋桁幅は識別用の模式表現。線路の中心線、接続端点、複線間隔の定義はそのまま使用する。Windowsの `npm.cmd test`（29件）、`npm.cmd run build`、Chromeでプレビュー・配置・JSON保存を確認。
- DS・DC系の複線橋脚計画は、2本の線路が同じ継ぎ目に接続したことを確認し、両線に同じ高さを設定する。橋脚位置は継ぎ目の中央に1か所だけ表示する。[TOMIX 3044](https://www.tomytec.co.jp/tomix/products/n/3044.html)はDS〜D9のセットで、複線スラブ用のカップリングは別売。公式製品情報では取付面の各高さを確認できなかったため、CADの割り当ては設計上の必要高さまで。型番・番号への変換と中間支持は未実装。Windowsで `npm.cmd test`（30件）、`npm.cmd run build`、ChromeでDS280の自動配置、保存、Undo、交差チェックを確認。
- 複線の目標高さには単線PC橋脚P1〜P10の取付面高さを選択できる。WindowsのChromeでDS280のP1相当（13 mm）の反映と保存、選択した区間が短い場合の不足本数表示を確認。
- 橋脚ラベルは既定でP番号のみを表示する。規格高さに一致しない値には、最も近いP番号を使用する。位置と高さの保存値は表示設定から独立。Windowsで `npm.cmd test`（30件）、`npm.cmd run build`、Chromeで途中のラベルを含むP表記とmm表記の切り替え、設定の保存を確認。
- 複線のP番号による自動配置は開始・目標の両端をP番号で受け、継ぎ目ごとに規格高さを1段上げる。任意のmm指定は別の入力モードで扱う。Windowsで `npm.cmd test`（31件）、`npm.cmd run build`、ChromeでDS280とDC317・280をつないだ区間のP1→P2→P3、mm表示、保存、Undoを確認。
