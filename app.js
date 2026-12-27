// 出欠確認システム（入口）
// URLに ?id=イベントID があればイベント画面、無ければイベント作成画面を表示する
import { ensureSignedIn } from './js/firebase.js';
import { setupBaseLayout } from './js/ui.js';
import { renderCreateEventPage } from './js/createPage.js';
import { renderEventPage } from './js/eventPage.js';
import { setupFooter } from './js/legal.js';

const appDiv = document.getElementById('app');
setupBaseLayout(appDiv);
setupFooter();

const eventId = new URLSearchParams(window.location.search).get('id');

// 各イベントのページには参加者の名前などが載るため、検索結果に出さない（noindex）
// （Google は JavaScript を実行してから判断するので、ここで追加しても有効）
if (eventId) {
    // サービスの説明（使い方・よくある質問）はイベントのページでは出さない
    document.getElementById('about')?.remove();
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex, nofollow, noarchive';
    document.head.appendChild(robots);
}

// ログインは裏で始めておく（表示は待たせない。書き込むときに各画面で完了を待つ）
ensureSignedIn().catch((e) => console.error('匿名ログインに失敗しました（Firebase の Authentication で「匿名」が有効か確認してください）', e));

if (eventId) {
    renderEventPage(appDiv, eventId).catch((e) => {
        console.error(e);
        appDiv.innerHTML = `<div class="text-center text-rose-500 py-10">接続エラーが発生しました。ページを再読み込みしてください。</div>`;
    });
} else {
    renderCreateEventPage(appDiv);
}
