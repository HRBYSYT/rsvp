// 割り勘ページ（メンバーを登録して、立て替えを記録 → 精算方法を表示）
import { doc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { db } from './firebase.js';
import { escapeHTML, formatDateDisplay, formatDateJa, RETENTION_DAYS } from './utils.js';
import { showModal, showManualCopy, svgEdit } from './ui.js';
import { lineShareUrl } from './share.js';
import { setupCopyButton, btnSm } from './pageParts.js';
import { setupDeleteButton } from './admin.js';
import { setupSettlement } from './settlement.js';
import { warikanFormHTML, setupWarikanForm, readWarikanForm } from './warikanForm.js';

export function renderWarikanPage({ appDiv, id, user, eventData, expireAt, eventUrl, ensureAdmin, requirePin }) {
    const eventRef = doc(db, "events", id);
    const members = eventData.members || [];
    document.title = eventData.name || '割り勘';

    appDiv.innerHTML = `
        <div id="eventDisplayArea" class="mb-6 relative">
            <div class="flex justify-end mb-1">
                <div class="flex items-center gap-1.5 flex-wrap justify-end">
                    <a href="${escapeHTML(lineShareUrl(eventData.name || '', eventUrl, '立て替えの記録・精算はこちらから'))}" target="_blank" rel="noopener noreferrer" class="${btnSm} bg-[#06C755] text-white border-[#06C755] hover:bg-[#05a948]">LINEで送る</a>
                    <button id="copyBtn" type="button" class="${btnSm} bg-stone-200 text-stone-700 border-stone-300 hover:bg-stone-300">URLをコピー</button>
                    <button id="editEventBtn" type="button" class="text-[10px] md:text-xs text-stone-500 hover:text-[#7B2C3A] flex items-center transition bg-transparent px-1 py-1 whitespace-nowrap">${svgEdit} 編集</button>
                </div>
            </div>

            <div class="mb-1"><span class="inline-block text-[10px] md:text-xs font-bold text-[#7B2C3A] border border-[#7B2C3A] px-1.5 py-0.5 rounded-sm tracking-wider">割り勘</span></div>
            <h1 class="text-xl md:text-2xl font-bold text-stone-800 mb-4 pb-2 border-b-2 border-[#7B2C3A] break-words w-full">${escapeHTML(eventData.name)}</h1>

            <div class="space-y-2 mb-4 text-sm text-stone-700 leading-relaxed px-1">
                ${eventData.date ? `
                <div class="flex flex-col md:flex-row md:items-center">
                    <span class="font-bold w-20 text-stone-500 shrink-0">日にち</span>
                    <span>${escapeHTML(formatDateDisplay(eventData.date))}</span>
                </div>` : ''}
                <div class="flex flex-col md:flex-row md:items-start">
                    <span class="font-bold w-20 text-stone-500 shrink-0">メンバー</span>
                    <span class="flex flex-wrap gap-1 mt-0.5">${members.map((m) => `<span class="text-xs bg-white border border-stone-200 rounded-sm px-1.5 py-0.5">${escapeHTML(m.name)}</span>`).join('')}</span>
                </div>
            </div>

            ${eventData.description
                ? `<div class="bg-[#F4F1EA] p-4 text-sm text-stone-700 leading-loose whitespace-pre-wrap break-words rounded-sm border border-stone-200">${escapeHTML(eventData.description)}</div>` : ''}
        </div>

        <form id="eventEditArea" autocomplete="off" onsubmit="return false;" class="mb-8 hidden bg-[#F4F1EA] p-3 md:p-5 border border-stone-200 rounded-sm w-full overflow-hidden"></form>

        <div id="settlementRoot"></div>

        <div class="mt-10 pt-6 border-t border-stone-200 flex flex-col items-center gap-4">
            <p class="text-[10px] md:text-xs text-stone-500 text-center leading-relaxed">
                この割り勘は <span class="font-bold">${escapeHTML(formatDateJa(expireAt))}</span> 以降に、記録も含めて自動で削除されます。<br>
                <span class="text-stone-400">（${eventData.date ? '日にち' : '作成・最終編集日'}から${RETENTION_DAYS}日後${eventData.date ? '' : '。延ばしたいときは「編集」から保存し直してください'}）</span>
            </p>
            <a href="${window.location.pathname}" target="_blank" rel="noopener noreferrer" class="text-xs text-stone-500 hover:text-[#7B2C3A] font-bold transition">別のイベントを新しく作る</a>
            <button id="deleteEventBtn" type="button" class="text-[10px] text-stone-400 hover:text-red-500 transition">この割り勘を完全に削除する</button>
        </div>
    `;

    setupCopyButton(document.getElementById('copyBtn'), eventUrl, showManualCopy);
    setupDeleteButton(document.getElementById('deleteEventBtn'), { id, user, requirePin });

    const settlement = setupSettlement({
        root: document.getElementById('settlementRoot'),
        eventId: id,
        heading: '立て替え・精算',
        note: '誰かが立て替えたら記録してください。誰が誰にいくら払えばよいかを自動で計算します。払い終えたら「精算済みにする」を押してください。',
    });
    settlement.setMembers(members);

    // ------------------------------------------
    // 編集（名前・メンバーなど）
    // ------------------------------------------
    const displayArea = document.getElementById('eventDisplayArea');
    const editArea = document.getElementById('eventEditArea');

    document.getElementById('editEventBtn').addEventListener('click', async () => {
        if (!(await ensureAdmin('割り勘の編集'))) return;
        editArea.innerHTML = `
            <h2 class="text-base md:text-lg font-bold mb-4 text-[#7B2C3A] flex items-center">${svgEdit} 割り勘の編集</h2>
            ${warikanFormHTML(eventData)}
            <div class="flex gap-2 pt-4 w-full min-w-0">
                <button id="saveEditBtn" type="button" class="flex-1 bg-[#7B2C3A] text-white font-bold py-2.5 rounded-sm hover:bg-[#5A1F29] transition disabled:opacity-60">保存する</button>
                <button id="cancelEditBtn" type="button" class="bg-stone-300 px-4 py-2.5 rounded-sm font-bold text-stone-700 hover:bg-stone-400 transition">キャンセル</button>
            </div>`;
        setupWarikanForm(editArea);
        document.getElementById('cancelEditBtn').addEventListener('click', () => {
            editArea.classList.add('hidden');
            editArea.innerHTML = '';
            displayArea.classList.remove('hidden');
        });
        document.getElementById('saveEditBtn').addEventListener('click', saveEdit);
        displayArea.classList.add('hidden');
        editArea.classList.remove('hidden');
        editArea.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    async function saveEdit() {
        const result = readWarikanForm(editArea);
        if (result.error) return showModal('alert', '入力エラー', result.error);

        // 立て替えの記録に出てくる人は、メンバーから外せない（計算が合わなくなるため）
        const used = settlement.usedMemberIds();
        const removed = members.filter((m) => used.has(m.id) && !result.data.members.some((x) => x.id === m.id));
        if (removed.length) {
            return showModal('alert', 'メンバーを外せません',
                `${removed.map((m) => `「${escapeHTML(m.name)}」`).join('')}さんは立て替えの記録に含まれているため、外せません。<br>先に、その人が出てくる記録を修正・削除してください。`);
        }

        const saveBtn = document.getElementById('saveEditBtn');
        saveBtn.textContent = "保存中...";
        saveBtn.disabled = true;
        try {
            await updateDoc(eventRef, { ...result.data, updatedAt: serverTimestamp() });
            window.location.reload();
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '保存に失敗しました。もう一度お試しください。');
            saveBtn.textContent = "保存する";
            saveBtn.disabled = false;
        }
    }
}
