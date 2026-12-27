// トップページと機能ごとのページ（日程調整・割り勘）を src/page.html から作る
//
//   node scripts/build-pages.mjs
//     → index.html / schedule/index.html / warikan/index.html を生成
//
// 3つのページは同じアプリ（app.js）で、最初に開くタブと、検索エンジン向けのタイトル・説明文・
// 下の説明（使い方・よくある質問など）だけが違う。
// 文章を直すときは このファイル を、ページの共通部分（フッター・プライバシーポリシー等）を直すときは
// src/page.html を編集してから、このスクリプトを実行する（GitHub に push すると自動でも実行される）。
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildArticles, loadArticles } from './build-articles.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://rsvp.hrby.jp.net';
const SITE_NAME = '出欠確認システム';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------------
// 3ページ共通の「よくある質問」
// ------------------------------------------------------------------
const COMMON_FAQ = [
    ['本当に無料ですか？', 'はい、すべての機能を無料でお使いいただけます。'],
    ['会員登録やアプリのインストールは必要ですか？', '不要です。作る人も回答する人も、スマホやパソコンのブラウザで開くだけで使えます。LINEで送られてきたURLを開けば、そのまま入力できます。'],
    ['URLを知らない人に見られることはありますか？', 'ページは、URLを知っている人だけが開けます。一覧や検索結果には表示されません。ただし、URLを知っている人は誰でも見られるため、住所や電話番号などの個人情報は入力しないでください。'],
    ['データはいつ消えますか？', 'イベントの日にちから60日後に自動で削除されます（日にちを決めていない場合は、作成・最終編集日から60日後）。管理用パスワードを知っている人は、いつでも削除できます。'],
    ['作った人以外も編集できますか？', 'イベントの内容の編集や削除には、作成時に決めた管理用パスワード（数字4桁）が必要です。出欠・日程の回答や立て替えの記録は、URLを知っている人なら誰でも入力できます。'],
];

const NAV = [
    { key: 'rsvp', path: '/', label: '出欠確認', desc: '参加・未定・欠席を一覧で集計。会費の集金チェックも。' },
    { key: 'schedule', path: '/schedule/', label: '日程調整', desc: '候補日に〇△×で回答。決まったらそのまま出欠確認へ。' },
    { key: 'warikan', path: '/warikan/', label: '割り勘', desc: '立て替えを記録すると、誰が誰にいくら払うかを自動計算。' },
];

// ------------------------------------------------------------------
// ページごとの内容
// ------------------------------------------------------------------
const PAGES = [
    {
        key: 'rsvp',
        file: 'index.html',
        path: '/',
        title: '出欠確認・日程調整・割り勘｜登録不要・無料でLINEで共有できる幹事ツール',
        description: '登録不要・無料の出欠確認ツール。イベントを作ってURLをLINEで送るだけで、参加・未定・欠席を一覧で集計できます。会費の集金チェック、日程調整（決まったらそのまま出欠表に）、立て替えの割り勘計算まで、幹事の仕事がこれひとつで。',
        ogDescription: 'イベントを作ってURLをLINEで送るだけ。出欠の集計・会費の集金チェック・日程調整・割り勘まで、登録不要・無料で使える幹事ツールです。',
        heading: '出欠確認から集金・割り勘まで、幹事の仕事がこれひとつで',
        lead: '飲み会・忘年会・同窓会・サークルなどの出欠確認を、登録不要・無料でかんたんに。イベントのページを作ってURLをLINEで送るだけで、参加・未定・欠席がみんなの入力で一覧になります。日にちがまだ決まっていなければ日程調整から、当日の会費の集金チェックや、二次会代などの割り勘の計算まで、同じページで続けて使えます。',
        steps: [
            ['イベントを作る', 'イベント名・日時・場所・参加費などを入れて「作成」。登録やログインは不要です。'],
            ['URLをLINEで送る', '「LINEで送る」ボタンで、グループやトークにそのまま共有できます。'],
            ['みんなが入力', '名前と〇△×を入れてもらうだけで、人数が自動で集計されます。'],
        ],
        features: [
            ['出欠を一覧で集計', '参加・未定・欠席の人数をリアルタイムで表示。男女やカテゴリー（学年・部署など）ごとの絞り込みもできます。'],
            ['回答締切', '締切日を過ぎると回答できなくなります。無期限にもできます。'],
            ['会費の集金チェック', '幹事が「集金済み」をチェックすると、集金済みの人数・金額と未集金の人がすぐわかります。'],
            ['カレンダーに追加', 'Googleカレンダー・iPhoneのカレンダーにワンタップで予定を追加できます。'],
            ['割り勘・精算', 'お店代を誰かが立て替えたら記録するだけ。参加者の誰が誰にいくら払えばよいかを計算します。'],
            ['お店の情報', '住所は地図に、お店のURL（食べログなど）はリンクになります。'],
        ],
        scenes: ['飲み会', '忘年会・新年会', '歓送迎会', '同窓会', 'サークル・部活', 'PTA・町内会', '結婚式の二次会', 'オフ会'],
        faq: [
            ['LINEのグループでも使えますか？', 'はい。「LINEで送る」ボタンでグループに共有すると、メンバーはURLを開いて名前と出欠を入れるだけで回答できます。LINEのアカウントを持っていない人も、URLがあれば回答できます。'],
            ['日にちがまだ決まっていない場合は？', '「日程調整」で候補日を出して〇△×で回答してもらい、日にちが決まったらボタンひとつで出欠確認のページに切り替えられます。回答した人はそのまま名簿に入ります。'],
            ['会費を払ったかどうかを管理できますか？', '参加費を設定すると「集金チェック」が使えます。チェックを付けられるのは管理用パスワードを入れた幹事だけで、参加者は「済」の印だけ見られます。'],
        ],
    },
    {
        key: 'schedule',
        siteName: 'HRBY Tools',
        ogImage: 'ogp-schedule.png',
        ogAlt: '日程調整',
        file: 'schedule/index.html',
        path: '/schedule/',
        title: '日程調整ツール｜登録不要・無料、決まったらそのまま出欠確認へ',
        description: '登録不要・無料の日程調整ツール。候補日を並べてURLをLINEで送るだけで、みんなが〇△×で回答できます。〇が一番多い日がひと目でわかり、日程が決まったらボタンひとつで出欠確認のページに切り替え。回答した人はそのまま名簿になります。',
        ogDescription: '候補日にみんなが〇△×で回答。日程が決まったら、そのまま出欠確認のページに切り替えられる無料の日程調整ツールです。',
        heading: '日程調整から出欠確認まで、URLひとつで',
        lead: '飲み会や打ち合わせの日程調整を、登録不要・無料で。候補日を並べたページのURLをLINEで送ると、みんなが〇△×で回答できます。〇が一番多い日がひと目でわかり、日にちを決めたらボタンひとつで出欠確認のページに切り替え。回答した人はそのまま名簿に入るので、名前を入れ直してもらう必要はありません。',
        steps: [
            ['候補日を並べる', 'イベント名と候補日（開始時間は任意）を入れて作成。候補日は「追加」を押すと翌日が自動で入ります。'],
            ['URLをLINEで送る', '「LINEで送る」ボタンで共有。みんなは名前と〇△×を入れるだけです。'],
            ['決めて、出欠確認へ', '〇が多い日を選んで「決定」。そのまま出欠確認のページに切り替えられます。'],
        ],
        features: [
            ['〇が多い日がひと目でわかる', '〇の数が一番多い日程に色が付きます。△・×は薄く表示されるので、表が見やすくなっています。'],
            ['スマホでも見やすい表', 'スマホでは参加者が縦、日程が横の表に。名前は固定され、日程が多いときは横にスクロールできます。'],
            ['決定したらカレンダーに', '決まった日程は、Googleカレンダー・iPhoneのカレンダーにワンタップで追加できます。'],
            ['そのまま出欠確認へ', '決定日に〇の人は「参加」、△は「未定」、×は「欠席」として名簿に入ります。'],
            ['回答締切', '締切日を過ぎると回答できなくなります。無期限にもできます。'],
            ['コメント', '「19時半に着きます」などのコメントも一緒に入れられます。'],
        ],
        scenes: ['飲み会の日程決め', '同窓会', 'サークル・部活の練習日', 'ゼミ・打ち合わせ', '旅行の日程', '家族・親戚の集まり'],
        faq: [
            ['回答した後に修正できますか？', 'はい。表の名前を押すと、その人の回答を修正できます。'],
            ['日程を決めた後で変更できますか？', 'はい。管理用パスワードを入れると、決定の取り消しや別の日への変更ができます。'],
            ['出欠確認に切り替えないで使うこともできますか？', 'はい。日程を決めるだけで終わってもかまいません。出欠確認への切り替えは、ボタンを押したときだけ行われます。'],
        ],
    },
    {
        key: 'warikan',
        siteName: 'HRBY Tools',
        ogImage: 'ogp-warikan.png',
        ogAlt: '割り勘・精算',
        file: 'warikan/index.html',
        path: '/warikan/',
        title: '割り勘・精算ツール｜登録不要・無料で立て替えを自動計算',
        description: '登録不要・無料の割り勘ツール。旅行や飲み会で誰かが立て替えたお金を記録するだけで、誰が誰にいくら払えばよいかを自動で計算します。人によって負担額を変えることもでき、払い終えたら「精算済み」にチェック。URLをLINEで送ってみんなで記録できます。',
        ogDescription: '立て替えたお金を記録するだけで、誰が誰にいくら払えばよいかを自動計算。登録不要・無料で使える割り勘・精算ツールです。',
        heading: '立て替えの精算を、自動でかんたんに',
        lead: '旅行・BBQ・飲み会などで、誰かが立て替えたお金の精算を登録不要・無料で。「誰が・いくら・誰の分を」払ったかを記録するだけで、誰が誰にいくら払えばよいかを、なるべく少ない回数になるように自動で計算します。URLをLINEで送れば、メンバーみんなで記録していけます。',
        steps: [
            ['メンバーを登録', '名前（例：京都旅行）とメンバーを入れて作成。登録やログインは不要です。'],
            ['立て替えを記録', '内容・金額・立て替えた人・誰の分かを入れるだけ。URLを共有すればみんなで記録できます。'],
            ['精算する', '「〇〇さん → △△さん 3,000円」のように払い方が表示されます。払い終えたら「精算済み」に。'],
        ],
        features: [
            ['精算方法を自動計算', '誰が誰にいくら払えばよいかを、なるべく少ない回数になるように計算します。'],
            ['人によって負担額を変えられる', '「Aさんは3,000円、残りは均等」のように、一部の人だけ金額を指定できます。'],
            ['精算済みのチェック', '払い終えたら「精算済み」に。あとから立て替えを追加しても、払い終えた分を差し引いて計算し直します。'],
            ['メンバーごとの内訳', '立て替えた額・負担額・あといくら受け取る／払うかを一覧で確認できます。'],
            ['端数も自動で', '割り切れない端数は立て替えた人が持つので、ほかの人が1円多く払うことはありません。'],
            ['出欠確認と連携', '出欠確認のページの中でも、参加（〇）の人で割り勘ができます。'],
        ],
        scenes: ['旅行', 'BBQ・キャンプ', '飲み会の二次会', 'ルームシェア', 'プレゼント代', 'レンタカー・ガソリン代'],
        faq: [
            ['一部の人だけ負担額を変えられますか？', 'はい。「人によって負担額を変える」にチェックを入れると、人ごとの金額を入れられます。空欄の人は、残りの金額を均等に割ります。'],
            ['お金のやり取り（送金）もできますか？', 'いいえ。このツールは計算と記録だけを行います。実際の支払いは、現金や送金アプリなどでメンバー同士で行ってください。'],
            ['あとからメンバーを追加できますか？', 'はい。管理用パスワードを入れて「編集」から追加できます。'],
        ],
    },
];

// ------------------------------------------------------------------
// 部品
// ------------------------------------------------------------------
function headHTML(p) {
    return [
        `    <title>${esc(p.title)}</title>`,
        `    <meta name="description" content="${esc(p.description)}">`,
        `    <link rel="canonical" href="${SITE}${p.path}">`,
    ].join('\n');
}

function socialHTML(p) {
    const faq = [...p.faq, ...COMMON_FAQ];
    const ogImage = `${SITE}/${p.ogImage || 'ogp.png'}`;
    const jsonLd = [
        {
            '@context': 'https://schema.org',
            '@type': 'WebApplication',
            name: p.title.split('｜')[0],
            url: `${SITE}${p.path}`,
            description: p.description,
            applicationCategory: 'UtilitiesApplication',
            operatingSystem: 'Web',
            inLanguage: 'ja',
            isAccessibleForFree: true,
            offers: { '@type': 'Offer', price: '0', priceCurrency: 'JPY' },
            featureList: p.features.map(([t]) => t),
            publisher: { '@type': 'Organization', name: 'HRBY Tools' },
        },
        {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
        },
    ];
    return `    <!-- ========== OGP（SNSでシェアしたときの表示） ========== -->
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="${esc(p.siteName || SITE_NAME)}">
    <meta property="og:title" content="${esc(p.title)}">
    <meta property="og:description" content="${esc(p.ogDescription)}">
    <meta property="og:url" content="${SITE}${p.path}">
    <meta property="og:locale" content="ja_JP">
    <!--
      ▼ OGP画像（シェア時のサムネイル）
      推奨サイズ：1200 × 630 px（PNG / JPG）
      画像を差し替えるときは、リポジトリ直下の「${p.ogImage || 'ogp.png'}」を上書きしてください。
      ※ X（Twitter）・Facebook は相対パスを読めないため、https:// から始まる絶対URLで指定しています。
    -->
    <meta property="og:image" content="${ogImage}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="${esc(p.ogAlt || SITE_NAME)}">

    <!-- ========== Twitter（X）カード ========== -->
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${esc(p.title)}">
    <meta name="twitter:description" content="${esc(p.ogDescription)}">
    <meta name="twitter:image" content="${ogImage}">

    <!-- ========== 検索エンジン向けの補足情報（構造化データ） ========== -->
    <script type="application/ld+json">
${JSON.stringify(jsonLd, null, 2).split('\n').map((l) => `    ${l}`).join('\n')}
    </script>`;
}

function aboutHTML(p) {
    const faq = [...p.faq, ...COMMON_FAQ];
    return `    <section id="about" class="lp" aria-labelledby="aboutTitle">
        <nav class="lp-nav" aria-label="機能">
            ${NAV.map((n) => `<a href="${n.path}"${n.key === p.key ? ' aria-current="page"' : ''}>${esc(n.label)}</a>`).join('\n            ')}
        </nav>

        <h2 id="aboutTitle" class="lp-h2">${esc(p.heading)}</h2>
        <p class="lp-lead">${esc(p.lead)}</p>

        <h3 class="lp-h3">使い方</h3>
        <ol class="lp-steps">
            ${p.steps.map(([t, d], i) => `<li><span class="lp-step-num">${i + 1}</span><div><b>${esc(t)}</b><p>${esc(d)}</p></div></li>`).join('\n            ')}
        </ol>

        <h3 class="lp-h3">できること</h3>
        <ul class="lp-features">
            ${p.features.map(([t, d]) => `<li><b>${esc(t)}</b><p>${esc(d)}</p></li>`).join('\n            ')}
        </ul>

        <h3 class="lp-h3">こんな場面で</h3>
        <p class="lp-tags">${p.scenes.map((s) => `<span>${esc(s)}</span>`).join('')}</p>

        <h3 class="lp-h3">よくある質問</h3>
        <div class="lp-faq">
            ${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n            ')}
        </div>

        ${ARTICLES.length ? `<h3 class="lp-h3">幹事に役立つ記事</h3>
        <ul class="lp-links">
            ${ARTICLES.map((a) => `<li><a href="${a.path}"><b>${esc(a.h1)}</b></a></li>`).join('\n            ')}
            <li><a href="/articles/"><b>記事一覧を見る</b></a></li>
        </ul>

        ` : ''}<h3 class="lp-h3">ほかの機能・ツール</h3>
        <ul class="lp-links">
            ${NAV.filter((n) => n.key !== p.key).map((n) => `<li><a href="${n.path}"><b>${esc(n.label)}</b><span>${esc(n.desc)}</span></a></li>`).join('\n            ')}
            <li><a href="https://hrby.jp.net/"><b>HRBY Tools のほかのツール</b><span>動画編集・デザイン向けの無料ツール「RatioKit」など</span></a></li>
        </ul>
    </section>`;
}

// ------------------------------------------------------------------
// 生成
// ------------------------------------------------------------------
const ARTICLES = loadArticles();
const template = readFileSync(join(ROOT, 'src/page.html'), 'utf8');

// 先に読み込んでおくプログラム：app.js・js/ の全部と、そこから使っている外部のもの（Firebase・SortableJS）
const jsFiles = ['app.js', ...readdirSync(join(ROOT, 'js')).filter((f) => f.endsWith('.js')).sort().map((f) => `js/${f}`)];
const jsText = jsFiles.map((f) => readFileSync(join(ROOT, f), 'utf8')).join('\n');
const externals = [...new Set([...jsText.matchAll(/from ['"](https:[^'"]+)['"]/g)].map((m) => m[1]))].sort();
const preload = [
    '    <link rel="preconnect" href="https://firestore.googleapis.com" crossorigin>',
    '    <link rel="preconnect" href="https://identitytoolkit.googleapis.com" crossorigin>',
    ...[...externals, ...jsFiles.map((f) => `/${f}`)].map((u) => `    <link rel="modulepreload" href="${u}">`),
].join('\n');
const projectId = jsText.match(/projectId: "([^"]+)"/)[1];

for (const p of PAGES) {
    const html = template
        .replace('{{PRELOAD}}', preload)
        .replace('{{PROJECT_ID}}', projectId)
        .replace('{{GENERATED_NOTE}}', '<!-- このファイルは scripts/build-pages.mjs が src/page.html から自動で作ります。直接編集せず、そちらを編集してください。 -->')
        .replace('{{HEAD}}', headHTML(p))
        .replace('{{SOCIAL}}', socialHTML(p))
        .replace('{{MODE}}', p.key)
        .replace('{{ABOUT}}', aboutHTML(p));
    const out = join(ROOT, p.file);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, html);
    console.log(`生成: ${p.file}`);
}

// 解説記事
const articleUrls = buildArticles();

// サイトマップ（各イベントのページは個人情報を含むため載せない）
const today = new Date().toISOString().slice(0, 10);
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<!-- 検索エンジン向けのページ一覧（scripts/build-pages.mjs が自動で作ります）。各イベントのページ（?id=…）は個人情報を含むため載せない -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...PAGES.map((p) => [p.path, p.path === '/' ? '1.0' : '0.8']), ...articleUrls.map((u) => [u, '0.6'])].map(([path, priority]) => `  <url>
    <loc>${SITE}${path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>${priority}</priority>
  </url>`).join('\n')}
</urlset>
`;
// 日付だけが変わる場合は書き換えない（毎回差分が出ないように）
const sitemapPath = join(ROOT, 'sitemap.xml');
let current = '';
try { current = readFileSync(sitemapPath, 'utf8'); } catch (e) { /* 新規 */ }
const strip = (s) => s.replace(/<lastmod>[^<]*<\/lastmod>/g, '');
if (strip(current) !== strip(sitemap)) {
    writeFileSync(sitemapPath, sitemap);
    console.log('生成: sitemap.xml');
}
