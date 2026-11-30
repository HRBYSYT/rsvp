// イベント表示画面（イベント情報・共有・管理者による編集／削除）
import {
    doc, collection, getDoc, getDocs, updateDoc, writeBatch, deleteField, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { db } from './firebase.js';
import {
    escapeHTML, normalizeShopUrl, formatDateDisplay, formatDateJa, getExpireAt, isDeadlinePassed, RETENTION_DAYS,
} from './utils.js';
import { showModal, copyText, showManualCopy, svgEdit, svgCalendar } from './ui.js';
import { eventFormHTML, setupEventForm, readEventForm } from './eventForm.js';
import { setupRoster } from './roster.js';
import { ICS_ENDPOINT } from './config.js';
import {
    lineShareUrl, googleCalendarUrl, buildIcs, icsDataUrl, isIOS, isIOSNonSafari, isLineInAppBrowser, withOpenExternalBrowser,
} from './share.js';

// 名簿などを一括削除（一括書き込みは500件までなので分割）
async function deleteDocsInChunks(refs) {
    for (let i = 0; i < refs.length; i += 400) {
        const batch = writeBatch(db);
        refs.slice(i, i + 400).forEach((r) => batch.delete(r));
        await batch.commit();
    }
}

// 期限切れイベントの削除（本来は毎日の自動削除で消えるが、残っていた場合の予備）
async function deleteExpiredEvent(id) {
    try {
        const rsvpSnaps = await getDocs(collection(db, "events", id, "rsvps"));
        await deleteDocsInChunks(rsvpSnaps.docs.map((d) => d.ref));
        const batch = writeBatch(db);
        batch.delete(doc(db, "events", id, "private", "admin"));
        batch.delete(doc(db, "events", id));
        await batch.commit();
    } catch (e) {
        // 権限がない（旧データ等）場合は、毎日の自動削除に任せる
        console.warn('期限切れイベントの削除をスキップしました', e);
    }
}

export async function renderEventPage(appDiv, id, user) {
    appDiv.innerHTML = `<div class="text-center text-stone-500 py-10">読み込み中...</div>`;

    const eventRef = doc(db, "events", id);
    const myAdminRef = doc(db, "events", id, "admins", user.uid);

    let eventData;
    try {
        const eventSnap = await getDoc(eventRef);
        if (!eventSnap.exists()) {
            appDiv.innerHTML = `
                <div class="text-center text-[#7B2C3A] font-bold py-10">イベントが見つかりません。</div>
                <p class="text-center text-xs text-stone-500 mb-4">URLが間違っているか、削除されたイベントです。<br>（イベントは予定日から${RETENTION_DAYS}日後に自動で削除されます）</p>
                <div class="text-center"><a href="${window.location.pathname}" class="text-stone-500 hover:underline">トップへ戻る</a></div>`;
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
            <div class="text-center"><a href="${window.location.pathname}" class="text-stone-500 hover:underline">トップへ戻る</a></div>`;
        return;
    }

    // この端末が管理者として登録済みか（イベント作成者、または以前パスワードを入力した端末）
    let isAdminDevice = false;
    try {
        isAdminDevice = (await getDoc(myAdminRef)).exists();
    } catch (e) { /* 未登録扱い */ }

    let adminMode = false;
    const eventCategories = eventData.categories || [];
    const isClosed = () => isDeadlinePassed(eventData);

    document.title = eventData.name || '出欠確認システム';

    // 共有用のURL（余計なパラメータを除いたもの）
    const eventUrl = `${window.location.origin}${window.location.pathname}?id=${encodeURIComponent(id)}`;

    // ------------------------------------------
    // 表示用の文字列
    // ------------------------------------------
    const dateStr = formatDateDisplay(eventData.date);
    const timeStr = (eventData.startTime || eventData.endTime)
        ? `${eventData.startTime || '未定'} 〜 ${eventData.endTime || '未定'}` : '';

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

    const googleUrl = googleCalendarUrl(eventData, eventUrl);
    // iPhone の Safari は、ページ内で作った予定データ（data URL）を開けないため、
    // Google Apps Script（gas/calendar.gs）が配信する本物の .ics ファイルを開く。
    // iPhone 以外は、ページ内で作った .ics をファイルとして保存させる
    const ics = buildIcs(eventData, id, eventUrl);
    const useIcsEndpoint = isIOS() && !!ICS_ENDPOINT;
    let icsHref = '';
    if (ics) {
        icsHref = useIcsEndpoint
            ? `${ICS_ENDPOINT}?${new URLSearchParams({ id, page: eventUrl }).toString()}`
            : icsDataUrl(ics);
    }

    const infoRow = (label, content, align = 'md:items-start') => `
        <div class="flex flex-col md:flex-row ${align}">
            <span class="font-bold w-20 text-stone-500 shrink-0">${label}</span>
            <span class="min-w-0">${content}</span>
        </div>`;

    const btnSm = "px-2 py-1 text-[10px] md:text-xs font-bold transition rounded-sm border whitespace-nowrap shadow-sm";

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

            ${googleUrl ? `
            <div class="mb-4 px-1 text-xs">
                <div class="font-bold text-stone-500 mb-1.5">${svgCalendar}カレンダーに追加</div>
                <div class="flex flex-wrap items-center gap-2">
                    <a href="${escapeHTML(googleUrl)}" target="_blank" rel="noopener noreferrer" class="${btnSm} bg-white text-stone-700 border-stone-300 hover:bg-stone-100">Googleカレンダー</a>
                    <a id="icsBtn" href="${escapeHTML(icsHref)}" ${useIcsEndpoint ? '' : 'download="event.ics"'} class="${btnSm} bg-white text-stone-700 border-stone-300 hover:bg-stone-100">iPhone</a>
                </div>
            </div>
            ` : ''}

            ${eventData.description
                ? `<div class="bg-[#F4F1EA] p-4 text-sm text-stone-700 leading-loose whitespace-pre-wrap break-words rounded-sm border border-stone-200">${escapeHTML(eventData.description)}</div>` : ''}
        </div>

        <!-- 編集フォーム（「編集」を押したときに中身を作る） -->
        <form id="eventEditArea" autocomplete="off" onsubmit="return false;" class="mb-8 hidden bg-[#F4F1EA] p-3 md:p-5 border border-stone-200 rounded-sm w-full overflow-hidden"></form>

        <div id="rosterRoot"></div>

        <div class="mt-10 pt-6 border-t border-stone-200 flex flex-col items-center gap-4">
            <p class="text-[10px] md:text-xs text-stone-500 text-center leading-relaxed">
                このイベントは <span class="font-bold">${escapeHTML(formatDateJa(expireAt))}</span> 以降に、名簿も含めて自動で削除されます。<br>
                <span class="text-stone-400">（予定日から${RETENTION_DAYS}日後${eventData.date ? '' : '。日にち未定のため作成・最終編集日から数えています'}）</span>
            </p>
            <a href="${window.location.pathname}" target="_blank" rel="noopener noreferrer" class="text-xs text-stone-500 hover:text-[#7B2C3A] font-bold transition">別のイベントを新しく作る</a>
            <button id="deleteEventBtn" type="button" class="text-[10px] text-stone-400 hover:text-red-500 transition">このイベントを完全に削除する</button>
        </div>
    `;

    const roster = setupRoster({
        root: document.getElementById('rosterRoot'),
        eventId: id,
        categories: eventCategories,
        getAdminMode: () => adminMode,
        isClosed,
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
    const copyBtn = document.getElementById('copyBtn');
    copyBtn.addEventListener('click', async () => {
        const ok = await copyText(eventUrl);
        if (!ok) return showManualCopy(eventUrl);
        copyBtn.textContent = "コピー済";
        copyBtn.classList.add("bg-[#7B2C3A]", "text-white", "border-[#7B2C3A]");
        copyBtn.classList.remove("bg-stone-200", "text-stone-700", "border-stone-300");
        setTimeout(() => {
            copyBtn.textContent = "URLをコピー";
            copyBtn.classList.remove("bg-[#7B2C3A]", "text-white", "border-[#7B2C3A]");
            copyBtn.classList.add("bg-stone-200", "text-stone-700", "border-stone-300");
        }, 2000);
    });

    const icsBtn = document.getElementById('icsBtn');
    if (icsBtn) {
        icsBtn.addEventListener('click', async (e) => {
            // LINEの中のブラウザではカレンダーに追加できないため、Safari等で開き直す
            if (isLineInAppBrowser()) {
                e.preventDefault();
                await showModal('alert', 'カレンダーに追加', 'LINEの中のブラウザでは追加できないため、Safariで開き直します。<br>開いたページで、もう一度「iPhone」を押してください。');
                window.location.href = withOpenExternalBrowser(eventUrl);
                return;
            }
            // iPhone の Chrome などは .ics を開けないため、Safari での操作を案内する
            if (isIOSNonSafari()) {
                e.preventDefault();
                const ok = await copyText(eventUrl);
                await showModal('alert', 'カレンダーに追加',
                    `iPhoneのカレンダーへの追加は、<b>Safari</b>でのみ使えます。<br>
                     ${ok ? 'このページのURLをコピーしたので、' : ''}Safariで開いて、もう一度「iPhone」を押してください。
                     <div class="mt-3 p-2 bg-stone-100 border border-stone-200 rounded-sm break-all select-all text-xs">${escapeHTML(eventUrl)}</div>`);
            }
            // 配信先が未設定だと iPhone では開けないので、Googleカレンダーを案内する
            else if (isIOS() && !ICS_ENDPOINT) {
                e.preventDefault();
                await showModal('alert', 'カレンダーに追加', 'iPhoneのカレンダーへの追加は準備中です。<br>お手数ですが「Googleカレンダー」をお使いください。');
            }
            // それ以外はリンク本来の動作（Safari: カレンダーに追加の画面 / PC: ファイルを保存）
        });
    }

    // ------------------------------------------
    // 管理者の確認
    // 正しいパスワードを付けて「管理者登録」を作れたら管理者（照合はサーバー側のルールで行う）
    // 一度成功した端末は、次回からパスワード不要
    // ------------------------------------------
    async function ensureAdmin(title) {
        if (isAdminDevice) return true;
        const pin = await showModal('prompt', title, '管理用パスワード(4桁)を入力してください。');
        if (pin === null) return false;
        if (!/^[0-9]{4}$/.test(pin)) {
            await showModal('alert', 'エラー', 'パスワードが違います。');
            return false;
        }

        const isLegacy = typeof eventData.pin === 'string';
        if (isLegacy && pin !== eventData.pin) {
            await showModal('alert', 'エラー', 'パスワードが違います。');
            return false;
        }

        try {
            const batch = writeBatch(db);
            if (isLegacy) {
                // 旧形式（イベント本体にパスワードがある）のデータを新形式に移す
                batch.set(doc(db, "events", id, "private", "admin"), { pin });
                batch.update(eventRef, { pin: deleteField(), expireAt, updatedAt: serverTimestamp() });
            }
            batch.set(myAdminRef, { pin, createdAt: serverTimestamp() });
            await batch.commit();
            if (isLegacy) delete eventData.pin;
            isAdminDevice = true;
            return true;
        } catch (e) {
            console.error(e);
            const msg = e && e.code === 'permission-denied' ? 'パスワードが違います。' : '通信エラーが発生しました。';
            await showModal('alert', 'エラー', msg);
            return false;
        }
    }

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
    document.getElementById('deleteEventBtn').addEventListener('click', async () => {
        if (!(await ensureAdmin('イベント削除'))) return;
        const confirmDel = await showModal('confirm', '警告', '本当に出欠データも含めて完全に削除しますか？<br>（この操作は取り消せません）');
        if (!confirmDel) return;
        try {
            const rsvpSnaps = await getDocs(collection(db, "events", id, "rsvps"));
            await deleteDocsInChunks(rsvpSnaps.docs.map((d) => d.ref));
            const batch = writeBatch(db);
            batch.delete(doc(db, "events", id, "private", "admin"));
            batch.delete(eventRef);
            batch.delete(myAdminRef);
            await batch.commit();
            await showModal('alert', '完了', 'イベントと名簿データを完全に削除しました。<br>トップ画面に戻ります。');
            window.location.assign(window.location.pathname);
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '削除に失敗しました。');
        }
    });
}
