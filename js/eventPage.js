// イベント表示画面（読み込み → 出欠確認 / 日程調整 の振り分け、出欠確認ページの表示・編集）
import {
    doc, collection, getDoc, getDocs, updateDoc, writeBatch, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { db } from './firebase.js';
import {
    escapeHTML, normalizeShopUrl, formatDateDisplay, formatDateJa, getExpireAt, isDeadlinePassed, normalizeStatus, RETENTION_DAYS, APP_ROOT,
} from './utils.js';
import { showModal, showManualCopy, svgEdit } from './ui.js';
import { eventFormHTML, setupEventForm, readEventForm } from './eventForm.js';
import { setupRoster } from './roster.js';
import { lineShareUrl } from './share.js';
import { calendarSectionHTML, setupCalendarButtons, setupCopyButton, btnSm } from './pageParts.js';
import { checkAdminDevice, createAdminGate, deleteExpiredEvent, setupDeleteButton } from './admin.js';
import { renderSchedulePage } from './schedulePage.js';
import { renderWarikanPage } from './warikanPage.js';
import { setupSettlement } from './settlement.js';

export async function renderEventPage(appDiv, id, user) {
    appDiv.innerHTML = `<div class="text-center text-stone-500 py-10">読み込み中...</div>`;

    const eventRef = doc(db, "events", id);

    let eventData;
    try {
        const eventSnap = await getDoc(eventRef);
        if (!eventSnap.exists()) {
            appDiv.innerHTML = `
                <div class="text-center text-[#7B2C3A] font-bold py-10">イベントが見つかりません。</div>
                <p class="text-center text-xs text-stone-500 mb-4">URLが間違っているか、削除されたイベントです。<br>（イベントは予定日から${RETENTION_DAYS}日後に自動で削除されます）</p>
                <div class="text-center"><a href="${APP_ROOT}" class="text-stone-500 hover:underline">トップへ戻る</a></div>`;
            return;
        }
        eventData = eventSnap.data();
    } catch (e) {
        console.error(e);
        appDiv.innerHTML = `<div class="text-center text-rose-500 py-10">読み込みエラーが発生しました。ページを再読み込みしてください。</div>`;
        return;
    }

    const expireAt = getExpireAt(eventData);
    if (expireAt <= new Date()) {
        await deleteExpiredEvent(id);
        appDiv.innerHTML = `
            <div class="text-center text-[#7B2C3A] font-bold py-10">このイベントは削除されました。</div>
            <p class="text-center text-xs text-stone-500 mb-4">予定日から${RETENTION_DAYS}日が経過したため、名簿も含めて自動で削除されました。</p>
            <div class="text-center"><a href="${APP_ROOT}" class="text-stone-500 hover:underline">トップへ戻る</a></div>`;
        return;
    }

    const isAdminDevice = await checkAdminDevice(id, user.uid);
    const { ensureAdmin, requirePin } = createAdminGate({ id, user, eventData, expireAt, isAdminDevice });

    // 共有用のURL（余計なパラメータを除いたもの）
    const eventUrl = `${window.location.origin}${APP_ROOT}?id=${encodeURIComponent(id)}`;

    if (eventData.type === 'schedule') {
        renderSchedulePage({ appDiv, id, user, eventData, expireAt, eventUrl, ensureAdmin, requirePin });
        return;
    }
    if (eventData.type === 'warikan') {
        renderWarikanPage({ appDiv, id, user, eventData, expireAt, eventUrl, ensureAdmin, requirePin });
        return;
    }

    let adminMode = false;
    const eventCategories = eventData.categories || [];
    const isClosed = () => isDeadlinePassed(eventData);

    document.title = eventData.name || '出欠確認システム';

    // ------------------------------------------
    // 表示用の文字列
    // ------------------------------------------
    const dateStr = formatDateDisplay(eventData.date);
    // 終了時間が無いときは「19:00〜」とだけ出す（「〜 未定」と出さない）
    const timeStr = eventData.startTime
        ? `${eventData.startTime}〜${eventData.endTime || ''}`
        : (eventData.endTime ? `〜${eventData.endTime}` : '');

    const addressHTML = eventData.address
        ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(eventData.address)}" target="_blank" rel="noopener noreferrer" class="text-blue-600 underline hover:text-blue-800 transition">${escapeHTML(eventData.address)}</a>`
        : '';

    // お店のURL（保存時に検証済みだが、念のため表示時にも再検証）
    const safeShopUrl = normalizeShopUrl(eventData.shopUrl) || '';
    const shopUrlHTML = safeShopUrl
        ? `<a href="${escapeHTML(safeShopUrl)}" target="_blank" rel="noopener noreferrer" class="text-blue-600 underline hover:text-blue-800 transition break-all">${escapeHTML(safeShopUrl)}</a>`
        : '';

    const deadlineHTML = eventData.deadline
        ? `${escapeHTML(formatDateDisplay(eventData.deadline))} 23:59まで${isClosed() ? ' <span class="ml-1 text-xs font-bold text-white bg-stone-500 px-1.5 py-0.5 rounded-sm">締切済み</span>' : ''}`
        : '無期限';

    const calendarHTML = calendarSectionHTML(eventData, id, eventUrl);

    const infoRow = (label, content, align = 'md:items-start') => `
        <div class="flex flex-col md:flex-row ${align}">
            <span class="font-bold w-20 text-stone-500 shrink-0">${label}</span>
            <span class="min-w-0">${content}</span>
        </div>`;

    appDiv.innerHTML = `
        <div id="eventDisplayArea" class="mb-6 relative">
            <div class="flex justify-end mb-1">
                <div class="flex items-center gap-1.5 flex-wrap justify-end">
                    <a id="lineBtn" href="${escapeHTML(lineShareUrl(eventData.name || '', eventUrl))}" target="_blank" rel="noopener noreferrer" class="${btnSm} bg-[#06C755] text-white border-[#06C755] hover:bg-[#05a948]">LINEで送る</a>
                    <button id="copyBtn" type="button" class="${btnSm} bg-stone-200 text-stone-700 border-stone-300 hover:bg-stone-300">URLをコピー</button>
                    <button id="editEventBtn" type="button" class="text-[10px] md:text-xs text-stone-500 hover:text-[#7B2C3A] flex items-center transition bg-transparent px-1 py-1 whitespace-nowrap">${svgEdit} 編集</button>
                </div>
            </div>

            <h1 class="text-xl md:text-2xl font-bold text-stone-800 mb-4 pb-2 border-b-2 border-[#7B2C3A] break-words w-full">${escapeHTML(eventData.name)}</h1>

            <div class="space-y-2 mb-4 text-sm text-stone-700 leading-relaxed px-1">
                ${infoRow('日程', `${escapeHTML(dateStr)} ${escapeHTML(timeStr)}`, 'md:items-center')}
                ${infoRow('場所', eventData.location ? escapeHTML(eventData.location) : '未定')}
                ${eventData.address ? infoRow('住所', addressHTML) : ''}
                ${safeShopUrl ? infoRow('お店', shopUrlHTML) : ''}
                ${eventData.fee ? infoRow('参加費', escapeHTML(eventData.fee), 'md:items-center') : ''}
                ${infoRow('回答締切', deadlineHTML, 'md:items-center')}
            </div>

            ${calendarHTML ? `<div class="mb-4 px-1 text-xs">${calendarHTML}</div>` : ''}

            ${eventData.description
                ? `<div class="bg-[#F4F1EA] p-4 text-sm text-stone-700 leading-loose whitespace-pre-wrap break-words rounded-sm border border-stone-200">${escapeHTML(eventData.description)}</div>` : ''}
        </div>

        <!-- 編集フォーム（「編集」を押したときに中身を作る） -->
        <form id="eventEditArea" autocomplete="off" onsubmit="return false;" class="mb-8 hidden bg-[#F4F1EA] p-3 md:p-5 border border-stone-200 rounded-sm w-full overflow-hidden"></form>

        <div id="rosterRoot"></div>

        <!-- 割り勘・精算（二次会やお店代の立て替えなど。記録が無いうちは閉じておく） -->
        <div class="mt-10">
            <button id="settlementToggle" type="button" class="w-full flex items-center justify-between gap-2 bg-white border border-stone-200 rounded-sm px-3 py-2.5 text-sm font-bold text-stone-700 hover:border-[#7B2C3A] transition">
                <span>割り勘・精算 <span class="text-xs font-normal text-stone-500">（お店代などを誰かが立て替えたとき）</span></span>
                <span id="settlementToggleMark" class="text-[#7B2C3A]">＋</span>
            </button>
            <div id="settlementRoot" class="hidden mt-4"></div>
        </div>

        <div class="mt-10 pt-6 border-t border-stone-200 flex flex-col items-center gap-4">
            <p class="text-[10px] md:text-xs text-stone-500 text-center leading-relaxed">
                このイベントは <span class="font-bold">${escapeHTML(formatDateJa(expireAt))}</span> 以降に、名簿も含めて自動で削除されます。<br>
                <span class="text-stone-400">（予定日から${RETENTION_DAYS}日後${eventData.date ? '' : '。日にち未定のため作成・最終編集日から数えています'}）</span>
            </p>
            <a href="${APP_ROOT}" target="_blank" rel="noopener noreferrer" class="text-xs text-stone-500 hover:text-[#7B2C3A] font-bold transition">別のイベントを新しく作る</a>
            <button id="deleteEventBtn" type="button" class="text-[10px] text-stone-400 hover:text-red-500 transition">このイベントを完全に削除する</button>
        </div>
    `;

    const settlementRoot = document.getElementById('settlementRoot');
    const toggleSettlement = (open) => {
        settlementRoot.classList.toggle('hidden', !open);
        document.getElementById('settlementToggleMark').textContent = open ? '－' : '＋';
    };
    let settlementTouched = false;
    document.getElementById('settlementToggle').addEventListener('click', () => {
        settlementTouched = true;
        toggleSettlement(settlementRoot.classList.contains('hidden'));
    });
    const settlement = setupSettlement({
        root: settlementRoot,
        eventId: id,
        heading: '立て替え・精算',
        note: '参加（〇）の人で割り勘します。誰かが立て替えたら記録してください。払い終えたら「精算済みにする」を押してください。',
        emptyMembersMessage: '出欠が「〇」の人がいると、割り勘の記録ができるようになります。',
        // 記録があれば最初から開いておく
        onExpensesChange: (count) => { if (count > 0 && !settlementTouched) toggleSettlement(true); },
    });

    const roster = setupRoster({
        root: document.getElementById('rosterRoot'),
        eventId: id,
        categories: eventCategories,
        getAdminMode: () => adminMode,
        isClosed,
        fee: eventData.fee || '',
        requestAdmin: () => ensureAdmin('集金チェック'),
        onData: (list) => {
            // 割り勘の対象に選べるのは参加（〇）の人。名前は名簿の全員分を渡す（記録に残っている人の表示用）
            const nameOf = (r) => `${r.lastName || ''} ${r.firstName || ''}`.trim() || '（名前なし）';
            const attending = list.filter((r) => normalizeStatus(r.status) === '〇')
                .sort((a, b) => (a.order ?? 999999) - (b.order ?? 999999))
                .map((r) => ({ id: r.id, name: nameOf(r) }));
            settlement.setMembers(attending, list.map((r) => [r.id, nameOf(r)]));
        },
    });
    roster.render();

    // 締切時刻をまたいだら表示を切り替える
    if (eventData.deadlineAt && !isClosed()) {
        const msLeft = eventData.deadlineAt.toDate().getTime() - Date.now();
        if (msLeft < 2 ** 31 - 1) setTimeout(() => roster.render(), msLeft + 1000);
    }

    // ------------------------------------------
    // 共有
    // ------------------------------------------
    setupCopyButton(document.getElementById('copyBtn'), eventUrl, showManualCopy);
    setupCalendarButtons(appDiv, eventUrl);

    // ------------------------------------------
    // 編集
    // ------------------------------------------
    const displayArea = document.getElementById('eventDisplayArea');
    const editArea = document.getElementById('eventEditArea');

    function closeEditForm() {
        editArea.classList.add('hidden');
        editArea.innerHTML = '';
        displayArea.classList.remove('hidden');
        adminMode = false;
        roster.render();
    }

    document.getElementById('editEventBtn').addEventListener('click', async () => {
        if (!(await ensureAdmin('イベントの編集'))) return;

        // 開くたびに保存済みの内容から作り直す（キャンセルした変更が残らないように）
        editArea.innerHTML = `
            <h2 class="text-base md:text-lg font-bold mb-4 text-[#7B2C3A] flex items-center">${svgEdit} イベント情報の編集</h2>
            ${eventFormHTML(eventData)}
            <div class="flex gap-2 pt-4 w-full min-w-0">
                <button id="saveEditBtn" type="button" class="flex-1 bg-[#7B2C3A] text-white font-bold py-2.5 rounded-sm hover:bg-[#5A1F29] transition disabled:opacity-60">保存する</button>
                <button id="cancelEditBtn" type="button" class="bg-stone-300 px-4 py-2.5 rounded-sm font-bold text-stone-700 hover:bg-stone-400 transition">キャンセル</button>
            </div>
        `;
        setupEventForm(editArea, eventData);

        document.getElementById('cancelEditBtn').addEventListener('click', closeEditForm);
        document.getElementById('saveEditBtn').addEventListener('click', saveEdit);

        adminMode = true;
        roster.render();
        displayArea.classList.add('hidden');
        editArea.classList.remove('hidden');
        editArea.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    async function saveEdit() {
        const result = readEventForm(editArea);
        if (result.error) return showModal('alert', '入力エラー', result.error);

        const saveBtn = document.getElementById('saveEditBtn');
        saveBtn.textContent = "保存中...";
        saveBtn.disabled = true;
        try {
            await updateDoc(eventRef, { ...result.data, updatedAt: serverTimestamp() });

            // カテゴリー名を変更した場合は、名簿側のカテゴリー名もそろえる
            if (result.categoryUpdates.length > 0) {
                const rsvpSnaps = await getDocs(collection(db, "events", id, "rsvps"));
                const targets = [];
                rsvpSnaps.forEach((d) => {
                    const match = result.categoryUpdates.find((u) => u.old === d.data().category);
                    if (match) targets.push({ ref: d.ref, category: match.new });
                });
                for (let i = 0; i < targets.length; i += 400) {
                    const batch = writeBatch(db);
                    targets.slice(i, i + 400).forEach((t) => batch.update(t.ref, { category: t.category }));
                    await batch.commit();
                }
            }
            window.location.reload();
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '保存に失敗しました。もう一度お試しください。');
            saveBtn.textContent = "保存する";
            saveBtn.disabled = false;
        }
    }

    // ------------------------------------------
    // 削除
    // ------------------------------------------
    setupDeleteButton(document.getElementById('deleteEventBtn'), { id, user, requirePin });
}
