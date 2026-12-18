// 解説記事のページを作る（scripts/build-pages.mjs から呼ばれる）
//
//   src/articles/<slug>.html … 記事の本文。1行目に <!--{ ... }--> で記事の情報（JSON）を書く
//     { "title": "検索結果に出るタイトル", "h1": "ページの見出し", "description": "説明文",
//       "date": "公開日 YYYY-MM-DD", "updated": "更新日（任意）", "order": 並び順 }
//   本文の中の書き方:
//     <h2 id="xxx">…</h2>     … 目次は h2 から自動で作る（id が必要）
//     <!--CTA:rsvp-->         … ツールへの案内（rsvp / schedule / warikan）
//
//   → articles/<slug>/index.html と、記事一覧 articles/index.html を生成
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://rsvp.hrby.jp.net';
const SITE_NAME = '出欠確認システム';
const OGP_IMAGE = `${SITE}/ogp.png`;
const CONTACT_URL = 'https://docs.google.com/forms/d/e/1FAIpQLScCkclOoLyLI-dLPS3wznEDlC-BztXgSoRe7ddxr2Een-SrZw/viewform?usp=pp_url&amp;entry.326907176=%E5%87%BA%E6%AC%A0%E7%A2%BA%E8%AA%8D%E3%83%BB%E6%97%A5%E7%A8%8B%E8%AA%BF%E6%95%B4%E3%83%BB%E5%89%B2%E3%82%8A%E5%8B%98';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dateJa = (d) => { const [y, m, day] = d.split('-'); return `${y}年${Number(m)}月${Number(day)}日`; };

// 記事の中に入れる、ツールへの案内
const CTAS = {
    rsvp: {
        title: '出欠確認・集金チェックが無料でできるツール',
        text: '登録不要。イベントを作ってURLをLINEで送るだけで、参加・未定・欠席が一覧になります。回答締切・未回答の人の確認・会費の集金チェックまでこれひとつで。',
        href: '/', button: '出欠確認ページを作る',
    },
    schedule: {
        title: '日程調整から出欠確認まで、URLひとつで',
        text: '候補日にみんなが〇△×で回答。〇が一番多い日がひと目でわかり、決まったらそのまま出欠確認のページに切り替えられます。登録不要・無料です。',
        href: '/schedule/', button: '日程調整ページを作る',
    },
    warikan: {
        title: '立て替えの精算を自動で計算',
        text: '誰が・いくら・誰の分を払ったかを記録するだけで、誰が誰にいくら払えばよいかを自動で計算します。端数の処理や、人によって負担額を変えるのにも対応。登録不要・無料です。',
        href: '/warikan/', button: '割り勘ページを作る',
    },
};
const ctaHTML = (key) => {
    const c = CTAS[key];
    return `<aside class="art-cta">
        <p class="art-cta-title">${esc(c.title)}</p>
        <p>${esc(c.text)}</p>
        <a href="${c.href}" class="art-cta-btn">${esc(c.button)}</a>
    </aside>`;
};

// src/articles の記事を読み込む（並び順は order、なければ公開日の新しい順）
export function loadArticles() {
    const dir = join(ROOT, 'src/articles');
    let files = [];
    try { files = readdirSync(dir).filter((f) => f.endsWith('.html')); } catch (e) { return []; }
    return files.map((f) => {
        const raw = readFileSync(join(dir, f), 'utf8');
        const m = raw.match(/^<!--(\{[\s\S]*?\})-->\s*/);
        if (!m) throw new Error(`${f}: 1行目に <!--{ ... }--> で記事の情報を書いてください`);
        const meta = JSON.parse(m[1]);
        const slug = f.replace(/\.html$/, '');
        return { slug, path: `/articles/${slug}/`, body: raw.slice(m[0].length), ...meta };
    }).sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || b.date.localeCompare(a.date));
}

function shell({ title, description, path, ogType, jsonLd, main }) {
    return `<!DOCTYPE html>
<!-- このファイルは scripts/build-articles.mjs が自動で作ります。記事は src/articles/ を編集してください。 -->
<html lang="ja">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}">
    <link rel="canonical" href="${SITE}${path}">
    <!-- 文字（Zen Maru Gothic・Google Fonts） -->
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic:wght@400;500;700&display=swap">
    <link rel="stylesheet" href="/styles.css">
    <link rel="icon" href="/favicon.svg" type="image/svg+xml">
    <link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">
    <link rel="apple-touch-icon" href="/apple-touch-icon.png">
    <meta name="theme-color" content="#7B2C3A">
    <meta property="og:type" content="${ogType}">
    <meta property="og:site_name" content="${esc(SITE_NAME)}">
    <meta property="og:title" content="${esc(title)}">
    <meta property="og:description" content="${esc(description)}">
    <meta property="og:url" content="${SITE}${path}">
    <meta property="og:locale" content="ja_JP">
    <meta property="og:image" content="${OGP_IMAGE}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${esc(title)}">
    <meta name="twitter:description" content="${esc(description)}">
    <meta name="twitter:image" content="${OGP_IMAGE}">
    <script type="application/ld+json">
${JSON.stringify(jsonLd, null, 2).split('\n').map((l) => `    ${l}`).join('\n')}
    </script>
</head>
<body class="bg-[#EFECE6] min-h-screen text-[#2B2523] font-sans antialiased">
    <header class="art-site-head">
        <a href="/" class="art-brand"><img src="/favicon.svg" alt="" width="28" height="28">${esc(SITE_NAME)}</a>
        <nav aria-label="メイン"><a href="/">ツール</a><a href="/articles/">記事一覧</a></nav>
    </header>

${main}

    <footer class="max-w-4xl mx-auto px-4 pb-10 text-center text-xs text-stone-500">
        <nav class="flex flex-wrap justify-center items-center gap-x-3 gap-y-2 mb-3" aria-label="サイト情報">
            <a href="/#privacy" class="footer-link">プライバシーポリシー</a>
            <span class="text-stone-300" aria-hidden="true">|</span>
            <a href="/#disclaimer" class="footer-link">免責事項</a>
            <span class="text-stone-300" aria-hidden="true">|</span>
            <a href="${CONTACT_URL}" target="_blank" rel="noopener" class="footer-link">お問い合わせ</a>
        </nav>
        <small class="text-stone-500">&copy; 2026 HRBY Tools</small>
    </footer>
</body>
</html>
`;
}

const breadcrumb = (items) => ({
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], i) => ({
        '@type': 'ListItem', position: i + 1, name, ...(path ? { item: `${SITE}${path}` } : {}),
    })),
});

function articlePage(a, all) {
    let body = a.body.replace(/<!--CTA:(\w+)-->/g, (_, key) => {
        if (!CTAS[key]) throw new Error(`${a.slug}: CTA:${key} はありません`);
        return ctaHTML(key);
    });
    const toc = [...body.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)].map(([, id, text]) => [id, text.replace(/<[^>]+>/g, '')]);
    const related = all.filter((x) => x.slug !== a.slug);

    const main = `    <main class="art-wrap">
        <nav class="art-crumbs" aria-label="パンくずリスト"><a href="/">${esc(SITE_NAME)}</a><span>›</span><a href="/articles/">記事一覧</a><span>›</span><span>${esc(a.h1)}</span></nav>
        <article class="art">
            <h1>${esc(a.h1)}</h1>
            <p class="art-meta">公開日：${dateJa(a.date)}${a.updated && a.updated !== a.date ? ` ／ 更新日：${dateJa(a.updated)}` : ''} ／ HRBY Tools</p>
            ${toc.length ? `<nav class="art-toc" aria-label="目次">
                <p class="art-toc-title">目次</p>
                <ol>${toc.map(([id, text]) => `<li><a href="#${id}">${text}</a></li>`).join('')}</ol>
            </nav>` : ''}
            ${body.trim()}
            ${related.length ? `<h2 id="related">関連記事</h2>
            <ul class="art-related">${related.map((r) => `<li><a href="${r.path}">${esc(r.h1)}</a></li>`).join('')}</ul>` : ''}
        </article>
    </main>`;

    const jsonLd = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'Article',
                headline: a.h1,
                description: a.description,
                image: OGP_IMAGE,
                datePublished: a.date,
                dateModified: a.updated || a.date,
                inLanguage: 'ja',
                author: { '@type': 'Organization', name: 'HRBY Tools', url: 'https://hrby.jp.net/' },
                publisher: { '@type': 'Organization', name: 'HRBY Tools', url: 'https://hrby.jp.net/' },
                mainEntityOfPage: `${SITE}${a.path}`,
            },
            breadcrumb([[SITE_NAME, '/'], ['記事一覧', '/articles/'], [a.h1]]),
        ],
    };
    return shell({ title: a.title, description: a.description, path: a.path, ogType: 'article', jsonLd, main });
}

function indexPage(all) {
    const title = '幹事に役立つ記事一覧｜出欠確認・集金・割り勘のコツ';
    const description = '飲み会や忘年会の幹事に役立つ記事の一覧です。LINEでの出欠確認のコツ、幹事のやることリスト、割り勘の端数や立て替えの精算方法などを解説しています。';
    const main = `    <main class="art-wrap">
        <nav class="art-crumbs" aria-label="パンくずリスト"><a href="/">${esc(SITE_NAME)}</a><span>›</span><span>記事一覧</span></nav>
        <article class="art">
            <h1>幹事に役立つ記事</h1>
            <p>飲み会・忘年会・旅行などの幹事をするときに迷いやすいポイントを、まとめて解説しています。</p>
            <ul class="art-index">${all.map((a) => `
                <li><a href="${a.path}"><b>${esc(a.h1)}</b><span>${esc(a.description)}</span></a></li>`).join('')}
            </ul>
            ${ctaHTML('rsvp')}
        </article>
    </main>`;
    const jsonLd = {
        '@context': 'https://schema.org',
        '@graph': [
            { '@type': 'CollectionPage', name: title, description, url: `${SITE}/articles/`, inLanguage: 'ja' },
            breadcrumb([[SITE_NAME, '/'], ['記事一覧']]),
        ],
    };
    return shell({ title, description, path: '/articles/', ogType: 'website', jsonLd, main });
}

// 生成して、サイトマップ用のURLの一覧を返す
export function buildArticles() {
    const all = loadArticles();
    if (all.length === 0) return [];
    for (const a of all) {
        const out = join(ROOT, 'articles', a.slug, 'index.html');
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, articlePage(a, all));
        console.log(`生成: articles/${a.slug}/index.html`);
    }
    mkdirSync(join(ROOT, 'articles'), { recursive: true });
    writeFileSync(join(ROOT, 'articles', 'index.html'), indexPage(all));
    console.log('生成: articles/index.html');
    return ['/articles/', ...all.map((a) => a.path)];
}
