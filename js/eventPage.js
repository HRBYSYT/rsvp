// イベント表示画面（読み込み → 出欠確認 / 日程調整 の振り分け、出欠確認ページの表示・編集）
import {
    doc, collection, getDoc, getDocs, updateDoc, writeBatch, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { db } from './firebase.js';
import {
    escapeHTML, normalizeShopUrl, formatDateDisplay, formatDateJa, getExpireAt, isDeadlinePassed, normalizeStatus, RETENTION_DAYS, APP_ROOT, eventPath, formatDateWithWeekday,
} from './utils.js';
import { showModal, showManualCopy, svgEdit } from './ui.js';
import { eventFormHTML, setupEventForm, readEventForm } from './eventForm.js';
import { setupRoster } from './roster.js';
import { lineShareUrl } from './share.js';
import {
    calendarSectionHTML, setupCalendarButtons, setupCopyButton, pageHeaderHTML, infoListHTML, shareBarHTML, descriptionHTML, createdNoticeHTML, consumeCreatedFlag,
} from './pageParts.js';
import { createAdminGate, deleteExpiredEvent, setupDeleteButton } from './admin.js';
import {
    readEvent, writeEvent, dropCache, pruneCaches, sameData, readPrefetched, stopLive, liveTimeout, reloadFresh, isBusy,
} from './live.js';
import { renderSchedulePage } from './schedulePage.js';
import { renderWarikanPage } from './warikanPage.js';
import { setupSettlement } from './settlement.js';

const backToTop = `<div class="text-center"><a href="${APP_ROOT}" class="text-stone-500 hover:underline">トップへ戻る</a></div>`;
const isExpired = (ev) => getExpireAt(ev) <= new Date();

// 最新のイベントを取得する（存在しなければ null）
async function fetchEvent(id) {
    const data = await readPrefetched().catch(() => undefined);
    if (data !== undefined) return data;
    const snap = await getDoc(doc(db, "events", id));
    return snap.exists() ? snap.data() : null;
}

// 前回見た内容（端末内の控え）があればすぐに表示し、最新の内容が届いたら確かめて、違っていれば作り直す
export async function renderEventPage(appDiv, id) {
    // 作成直後か（日程調整・割り勘のページにも渡す）
    const justCreated = consumeCreatedFlag();
    pruneCaches();

    let setReady = () => {};
    const show = (eventData, ready) => {
        stopLive();
        renderEvent(appDiv, id, eventData, { justCreated, ready });
    };

    const cached = readEvent(id);
    const usable = cached && !isExpired(cached);
    if (usable) show(cached, new Promise((resolve) => { setReady = resolve; }));

    let fresh;
    try {
        fresh = await fetchEvent(id);
    } catch (e) {
        console.error(e);
        // 控えを表示できていればそのままにする（つながれば名簿などは自動で更新される）
        if (usable) setReady(true);
        else appDiv.innerHTML = `<div class="text-center text-rose-500 py-10">読み込みエラーが発生しました。ページを再読み込みしてください。</div>`;
        return;
    }

    if (!fresh || isExpired(fresh)) {
        setReady(false);
        stopLive();
        dropCache(id);
        appDiv.innerHTML = fresh ? `
            <div class="text-center text-[#7B2C3A] font-bold py-10">このイベントは削除されました。</div>
            <p class="text-center text-xs text-stone-500 mb-4">予定日から${RETENTION_DAYS}日が経過したため、名簿も含めて自動で削除されました。</p>
            ${backToTop}` : `
            <div class="text-center text-[#7B2C3A] font-bold py-10">イベントが見つかりません。</div>
            <p class="text-center text-xs text-stone-500 mb-4">URLが間違っているか、削除されたイベントです。<br>（イベントは予定日から${RETENTION_DAYS}日後に自動で削除されます）</p>
            ${backToTop}`;
        if (fresh) await deleteExpiredEvent(id);
        return;
    }

    if (usable && sameData(cached, fresh)) return setReady(true);

    writeEvent(id, fresh);
    setReady(false);
    if (usable && isBusy(appDiv)) {
        appDiv.insertAdjacentHTML('afterbegin', `
            <div class="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E9CFC9] bg-[#FBF3F0] px-4 py-2.5 text-sm" role="status">
                <span>イベントの内容が更新されています。</span>
                <button type="button" data-reload class="min-h-[40px] px-3 font-bold text-[#7B2C3A] underline underline-offset-4">最新の内容にする</button>
            </div>`);
        appDiv.querySelector('[data-reload]').addEventListener('click', () => window.location.reload());
        return;
    }
    show(fresh, Promise.resolve(true));
}

function renderEvent(appDiv, id, eventData, { justCreated, ready }) {
    const eventRef = doc(db, "events", id);
    const expireAt = getExpireAt(eventData);
    const { ensureAdmin, requirePin } = createAdminGate({ id, eventData, expireAt, ready });

    // 共有用のURL（余計なパラメータを除いたもの）
    const path = eventPath(eventData.type, id);
    const eventUrl = `${window.location.origin}${path}`;
    // 以前の形のURL（トップ + ?id=）や、日程調整から切り替えた直後は、アドレス欄も今の種類のURLにそろえる
    if (window.location.pathname !== new URL(eventUrl).pathname) {
        try { window.history.replaceState(null, '', path); } catch (e) { /* 表示には影響しない */ }
    }

    if (eventData.type === 'schedule') {
        renderSchedulePage({ appDiv, id, eventData, expireAt, eventUrl, ensureAdmin, requirePin, justCreated });
        return;
    }
    if (eventData.type === 'warikan') {
        renderWarikanPage({ appDiv, id, eventData, expireAt, eventUrl, ensureAdmin, requirePin, justCreated });
        return;
    }

    let adminMode = false;
    const eventCategories = eventData.categories || [];
    const isClosed = () => isDeadlinePassed(eventData);

    document.title = eventData.name || '出欠確認システム';

    // ------------------------------------------
    // 表示用の文字列
    // ------------------------------------------
    // 終了時間が無いときは「19:00〜」とだけ出す（「〜 未定」と出さない）
    const timeStr = eventData.startTime
        ? `${eventData.startTime}〜${eventData.endTime || ''}`
        : (eventData.endTime ? `〜${eventData.endTime}` : '');

    const link = (href, text) => `<a href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer" class="text-[#7B2C3A] underline underline-offset-2 decoration-[#7B2C3A]/40 hover:decoration-[#7B2C3A] break-all">${escapeHTML(text)}</a>`;
    // お店のURL（保存時に検証済みだが、念のため表示時にも再検証）
    const safeShopUrl = normalizeShopUrl(eventData.shopUrl) || '';
    const shopLabel = safeShopUrl ? (() => { try { return new URL(safeShopUrl).hostname.replace(/^www\./, ''); } catch (e) { return safeShopUrl; } })() : '';

    const deadlineHTML = eventData.deadline
        ? `回答締切 ${escapeHTML(formatDateWithWeekday(eventData.deadline))} 23:59${isClosed() ? ' <span class="ml-1 text-xs font-bold text-white bg-stone-600 px-1.5 py-0.5 rounded-md">締切済み</span>' : ''}`
        : '回答締切なし';

    const calendarHTML = calendarSectionHTML(eventData, id, eventUrl);

    appDiv.innerHTML = `
        <div id="eventDisplayArea" class="mb-6 relative">
            ${pageHeaderHTML({ typeLabel: '出欠確認', title: eventData.name, date: eventData.date })}

            ${infoListHTML([
                { icon: 'time', label: '日時', html: escapeHTML(`${eventData.date ? formatDateWithWeekday(eventData.date) : '日にち未定'}${timeStr ? `　${timeStr}` : ''}`), muted: !eventData.date },
                { icon: 'place', label: '場所', html: eventData.location ? escapeHTML(eventData.location) : '場所は未定', muted: !eventData.location },
                eventData.address && { icon: 'map', label: '住所', html: link(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(eventData.address)}`, eventData.address) },
                safeShopUrl && { icon: 'shop', label: 'お店', html: link(safeShopUrl, shopLabel) },
                eventData.fee && { icon: 'fee', label: '参加費', html: `参加費 ${escapeHTML(eventData.fee)}` },
                { icon: 'deadline', label: '回答締切', html: deadlineHTML, muted: !eventData.deadline },
            ])}

            ${descriptionHTML(eventData.description)}

            ${justCreated ? createdNoticeHTML('rsvp') : ''}
            <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mb-2">
    ${shareBarHTML(lineShareUrl(eventData.name || '', eventUrl))}
                ${calendarHTML}
            </div>


        </div>

        <!-- 編集フォーム（「編集」を押したときに中身を作る） -->
        <form id="eventEditArea" autocomplete="off" onsubmit="return false;" class="mb-8 hidden bg-[#F4F1EA] p-3 md:p-5 border border-stone-200 rounded-md w-full overflow-hidden"></form>

        <div id="rosterRoot"></div>

        <!-- 割り勘・精算（二次会やお店代の立て替えなど。記録が無いうちは閉じておく） -->
        <div class="mt-10">
            <button id="settlementToggle" type="button" class="w-full flex items-center justify-between gap-3 bg-white border border-stone-200 rounded-lg px-4 py-3 min-h-[56px] text-left hover:border-[#7B2C3A] transition">
                <span>
                    <span class="block font-bold text-[#2B2523]">割り勘・精算</span>
                    <span class="block text-xs text-stone-600 mt-0.5">お店代などを誰かが立て替えたときに</span>
                </span>
                <span id="settlementToggleMark" class="shrink-0 text-[#7B2C3A] text-lg leading-none" aria-hidden="true">＋</span>
            </button>
            <div id="settlementRoot" class="hidden mt-4"></div>
        </div>

        <div class="mt-10 pt-6 border-t border-stone-200 flex flex-col items-center gap-4">
            <p class="text-xs text-stone-500 text-center leading-relaxed">
                このイベントは <span class="font-bold">${escapeHTML(formatDateJa(expireAt))}</span> 以降に、名簿も含めて自動で削除されます。<br>
                <span class="text-stone-500">（予定日から${RETENTION_DAYS}日後${eventData.date ? '' : '。日にち未定のため作成・最終編集日から数えています'}）</span>
            </p>
            <a href="${APP_ROOT}" target="_blank" rel="noopener noreferrer" class="text-xs text-stone-500 hover:text-[#7B2C3A] font-bold transition">別のイベントを新しく作る</a>
            <button id="deleteEventBtn" type="button" class="text-xs text-stone-500 hover:text-red-500 transition">このイベントを完全に削除する</button>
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
        if (msLeft < 2 ** 31 - 1) liveTimeout(() => roster.render(), msLeft + 1000);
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
                <button id="saveEditBtn" type="button" class="flex-1 bg-[#7B2C3A] text-white font-bold py-2.5 rounded-md hover:bg-[#5A1F29] transition disabled:opacity-60">保存する</button>
                <button id="cancelEditBtn" type="button" class="bg-stone-300 px-4 py-2.5 rounded-md font-bold text-stone-700 hover:bg-stone-400 transition">キャンセル</button>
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
            reloadFresh(id);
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
    setupDeleteButton(document.getElementById('deleteEventBtn'), { id, requirePin });
}
