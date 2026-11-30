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

try {
    const user = await ensureSignedIn();
    if (eventId) {
        await renderEventPage(appDiv, eventId, user);
    } else {
        renderCreateEventPage(appDiv, user);
    }
} catch (e) {
    console.error(e);
    appDiv.innerHTML = `
        <div class="text-center text-rose-500 py-10">接続エラーが発生しました。ページを再読み込みしてください。</div>
        <p class="text-center text-xs text-stone-400">（管理者の方へ：Firebase の Authentication で「匿名」ログインが有効になっているか確認してください）</p>`;
}
