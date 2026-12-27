// 日程調整ページ（候補日に〇△×で回答 → 幹事が決定 → 出欠確認ページへ切り替え）
import {
    doc, collection, addDoc, updateDoc, deleteDoc, writeBatch, deleteField, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { db, ensureSignedIn } from './firebase.js';
import { liveList, liveTimeout, reloadFresh } from './live.js';
import {
    escapeHTML, randomName, formatDateDisplay, formatDateJa, formatCandidate, weekdayJa, formatDateWithWeekday, isDeadlinePassed, computeExpireAt, RETENTION_DAYS, APP_ROOT,
} from './utils.js';
import { showModal, showManualCopy, svgEdit, svgMaru, svgSankaku, svgBatsu, SKELETON } from './ui.js';
import { lineShareUrl } from './share.js';
import {
    calendarSectionHTML, setupCalendarButtons, setupCopyButton, pageHeaderHTML, infoListHTML, shareBarHTML, descriptionHTML, createdNoticeHTML,
} from './pageParts.js';
import { scheduleFormHTML, setupScheduleForm, readScheduleForm } from './scheduleForm.js';
import { setupDeleteButton } from './admin.js';

// 回答の値: o=〇 t=△ x=×
const SYMBOLS = { o: svgMaru, t: svgSankaku, x: svgBatsu };
// 表の中の記号：〇を目立たせ、△と×は薄くする（〇の多い日が一目でわかるように）
const TABLE_SYMBOLS = {
    o: svgMaru.replace('w-4 h-4', 'w-5 h-5 md:w-6 md:h-6'),
    t: svgSankaku.replace('w-4 h-4', 'w-5 h-5 md:w-6 md:h-6').replace('text-amber-600', 'text-amber-600 opacity-50'),
    x: svgBatsu.replace('w-4 h-4', 'w-5 h-5 md:w-6 md:h-6').replace('text-rose-600', 'text-stone-300'),
};
const TO_RSVP_STATUS = { o: '〇', t: '△', x: '×' };

const ansBtnBase = "ans-btn w-12 h-11 flex items-center justify-center rounded-md border-2 transition";
const ansBtnOff = "border-stone-200 bg-white hover:border-stone-400";
const ansBtnOn = "border-[#7B2C3A] bg-[#F4F1EA]";

// closed: 回答締切を過ぎているか（締切が原因のときだけ締切のメッセージを出す）
function writeErrorMessage(e, closed) {
    if (e && e.code === 'permission-denied') {
        return closed
            ? '回答の締切を過ぎているため、保存できませんでした。<br>変更が必要な場合は幹事に連絡してください。'
            : '保存が許可されませんでした。<br>ページを再読み込みして、もう一度お試しください。';
    }
    return '通信エラーが発生しました。電波の良いところでもう一度お試しください。';
}

// 表示用の名前（旧データは name 1つ、新しいデータは姓・名に分かれている）
function displayName(a) {
    if (a.lastName || a.firstName) return `${a.lastName || ''} ${a.firstName || ''}`.trim();
    return a.name || '';
}

// 名簿に入れるときの姓・名
function splitName(a) {
    if (a.lastName || a.firstName) return { lastName: a.lastName || '', firstName: a.firstName || '' };
    return { lastName: a.name || '', firstName: '' };
}

export function renderSchedulePage({ appDiv, id, eventData, expireAt, eventUrl, ensureAdmin, requirePin, justCreated = false }) {
    const eventRef = doc(db, "events", id);
    const answersRef = collection(db, "events", id, "answers");
    const candidates = eventData.candidates || [];
    const decided = candidates.find((c) => c.id === eventData.decidedId) || null;
    const isClosed = () => isDeadlinePassed(eventData);

    let answers = [];
    let editingId = null; // 編集中の回答（新規なら null）
    let decideMode = false;

    document.title = eventData.name || '日程調整';

    // パソコンでは横幅を広く使う（回答者が多くても一度に見られるように）
    const pageWrap = document.getElementById('pageWrap');
    if (pageWrap) pageWrap.classList.add('lg:max-w-6xl');
    appDiv.classList.add('lg:max-w-none');

    const deadlineHTML = eventData.deadline
        ? `回答締切 ${escapeHTML(formatDateWithWeekday(eventData.deadline))} 23:59${isClosed() ? ' <span class="ml-1 text-xs font-bold text-white bg-stone-600 px-1.5 py-0.5 rounded-md">締切済み</span>' : ''}`
        : '回答締切なし';

    const decidedHTML = decided ? `
        <div class="mb-6 p-3 md:p-4 bg-white border-2 border-[#7B2C3A] rounded-md shadow-sm">
            <div class="text-xs font-bold text-[#7B2C3A] tracking-wider">日程が決まりました</div>
            <div class="text-lg md:text-xl font-bold text-stone-800 mt-0.5">${escapeHTML(formatCandidate(decided, { long: true }))}</div>
            <div class="mt-3 text-xs">${calendarSectionHTML(eventData, id, eventUrl)}</div>
            <div class="mt-4 pt-3 border-t border-stone-200">
                <p class="text-xs text-stone-600 mb-2 leading-relaxed">
                    出欠確認ページに切り替えると、回答した人がそのまま名簿に入ります。<br>
                    <span class="text-stone-500">（この日に〇 → 参加、△ → 未定、× → 欠席。参加費・お店・集金チェックも使えるようになります）</span>
                </p>
                <div class="flex flex-wrap items-center gap-2">
                    <button id="toRsvpBtn" type="button" class="bg-[#7B2C3A] text-white text-xs md:text-sm font-bold px-4 py-2 rounded-md shadow-sm hover:bg-[#5A1F29] transition disabled:opacity-60">出欠確認に切り替える（幹事用）</button>
                    <button id="undoDecideBtn" type="button" class="text-xs text-stone-500 hover:text-[#7B2C3A] underline underline-offset-2 transition px-1">決定を取り消す</button>
                </div>
            </div>
        </div>` : '';

    appDiv.innerHTML = `
        <div id="eventDisplayArea" class="mb-5 relative">
            ${pageHeaderHTML({ typeLabel: '日程調整', title: eventData.name, date: decided ? decided.date : '' })}

            ${infoListHTML([
                { icon: 'calendar', label: '候補日', html: decided ? escapeHTML(`${formatCandidate(decided, { long: true })} に決定`) : `候補日 ${candidates.length}件から調整中` },
                eventData.location && { icon: 'place', label: '場所', html: escapeHTML(eventData.location) },
                { icon: 'deadline', label: '回答締切', html: deadlineHTML, muted: !eventData.deadline },
            ])}

            ${descriptionHTML(eventData.description)}

            ${justCreated ? createdNoticeHTML('schedule') : ''}
            <div class="mb-5">
    ${shareBarHTML(lineShareUrl(eventData.name || '', eventUrl, '日程の回答はこちらから'))}
            </div>

            ${decidedHTML}
        </div>

        <form id="eventEditArea" autocomplete="off" onsubmit="return false;" class="mb-8 hidden bg-[#F4F1EA] p-3 md:p-5 border border-stone-200 rounded-md w-full overflow-hidden"></form>

        <div id="answerArea" class="mb-5 text-center">
            <div id="myAnswers" class="hidden mb-3 text-left"></div>
            <button id="toggleAnswerBtn" type="button" class="block w-full md:w-auto md:min-w-[20rem] mx-auto bg-[#7B2C3A] text-white text-base font-bold px-8 py-3.5 rounded-md shadow-md hover:bg-[#5A1F29] transition tracking-widest">日程を回答する</button>
            <p id="closedNotice" class="hidden text-sm font-bold text-stone-500 bg-stone-100 border border-stone-200 rounded-md py-3">回答は締め切られました</p>
        </div>
        <form id="answerForm" autocomplete="off" onsubmit="return false;" class="mb-8 bg-[#F4F1EA] p-4 md:p-5 border border-stone-200 rounded-lg hidden scroll-mt-4"></form>

        <div class="section-title !mb-2">
            <h2>回答状況</h2>
            <span id="answerCount" class="text-sm font-bold text-stone-600"></span>
        </div>
        <p class="text-xs text-stone-500 mb-1 pl-1 leading-snug">名前を押すと、その人の回答を変更できます。<span class="bg-emerald-50 border border-emerald-100 px-1">色付きの日程</span>は〇が一番多い日程です。表に入りきらないときは、横にスクロールできます。</p>
        <div id="tableContainer" class="bg-white border border-stone-200 rounded-md shadow-sm overflow-x-auto overscroll-x-none">
            ${SKELETON}
        </div>

        <div class="mt-4 text-center">
            <button id="decideBtn" type="button" class="min-h-[44px] text-sm font-bold text-[#7B2C3A] border border-[#7B2C3A] bg-white px-5 rounded-md hover:bg-[#7B2C3A] hover:text-white transition">${decided ? '決定した日程を変更する（幹事用）' : '日程を決定する（幹事用）'}</button>
        </div>

        <div class="mt-10 pt-6 border-t border-stone-200 flex flex-col items-center gap-4">
            <p class="text-xs text-stone-500 text-center leading-relaxed">
                この日程調整は <span class="font-bold">${escapeHTML(formatDateJa(expireAt))}</span> 以降に、回答も含めて自動で削除されます。<br>
                <span class="text-stone-500">（最後の候補日から${RETENTION_DAYS}日後）</span>
            </p>
            <a href="${APP_ROOT}" target="_blank" rel="noopener noreferrer" class="text-xs text-stone-500 hover:text-[#7B2C3A] font-bold transition">別のイベントを新しく作る</a>
            <button id="deleteEventBtn" type="button" class="text-xs text-stone-500 hover:text-red-500 transition">この日程調整を完全に削除する</button>
        </div>
    `;

    setupCopyButton(document.getElementById('copyBtn'), eventUrl, showManualCopy);
    setupCalendarButtons(appDiv, eventUrl);
    setupDeleteButton(document.getElementById('deleteEventBtn'), { id, requirePin });

    const answerForm = document.getElementById('answerForm');
    const toggleAnswerBtn = document.getElementById('toggleAnswerBtn');
    const tableContainer = document.getElementById('tableContainer');

    // ------------------------------------------
    // この端末で回答した人（「あなたの回答」として表示する）
    // ------------------------------------------
    const mineKey = `schedule-mine-${id}`;
    let mine = (() => { try { return new Set(JSON.parse(localStorage.getItem(mineKey) || '[]')); } catch (e) { return new Set(); } })();
    const rememberMine = (answerId) => {
        mine.add(answerId);
        try { localStorage.setItem(mineKey, JSON.stringify([...mine])); } catch (e) { /* 保存できなくても回答はできる */ }
    };
    const hasMine = () => answers.some((a) => mine.has(a.id));
    const hasMarks = (a) => Object.keys(a.answers || {}).some((k) => candidates.some((c) => c.id === k));
    let claiming = false; // 一覧にある名前を選んで回答中

    // ------------------------------------------
    // 回答フォーム
    // ------------------------------------------
    function closeAnswerForm() {
        answerForm.classList.add('hidden');
        answerForm.innerHTML = '';
        answerForm.dataset.view = '';
        editingId = null;
        claiming = false;
        updateAnswerButton();
    }

    function updateAnswerButton() {
        const formOpen = !answerForm.classList.contains('hidden') && !editingId && !claiming;
        const mineExists = hasMine();
        toggleAnswerBtn.textContent = formOpen ? '－ 閉じる' : (mineExists ? '＋ ほかの人の回答を追加' : '日程を回答する');
        [['bg-[#7B2C3A]', 'text-white', 'hover:bg-[#5A1F29]'], ['bg-white', 'text-[#7B2C3A]', 'border-2', 'border-[#7B2C3A]', 'hover:bg-[#FBF3F0]']]
            .forEach((classes, i) => classes.forEach((c) => toggleAnswerBtn.classList.toggle(c, i === 0 ? !mineExists : mineExists)));
    }

    // 「一覧にあなたの名前はありますか？」（出欠確認と同じ流れ）
    function openChooser() {
        editingId = null;
        claiming = false;
        const blank = answers.filter((a) => !hasMarks(a));
        const done = answers.filter((a) => hasMarks(a));
        const chip = (a, muted) => `<button type="button" data-pick="${escapeHTML(a.id)}" class="pick-chip min-h-[44px] px-3.5 rounded-md border-2 ${muted ? 'border-stone-200 text-stone-600' : 'border-[#E9CFC9] text-[#2B2523]'} bg-white text-sm font-bold hover:border-[#7B2C3A] transition">${escapeHTML(displayName(a))}</button>`;
        answerForm.innerHTML = `
            <div class="max-w-xl mx-auto">
                <p class="text-base font-bold text-[#7B2C3A]">一覧にあなたの名前はありますか？</p>
                <p class="text-sm text-stone-600 mt-1 mb-4">名前が入っている場合は、自分の名前を選んで回答・変更してください。</p>
                ${answers.length > 15 ? `<input type="text" id="pickSearch" name="${randomName()}" autocomplete="off" class="w-full border border-stone-300 rounded-md p-2.5 text-base mb-3 focus:outline-none focus:border-[#7B2C3A] bg-white" placeholder="名前で探す">` : ''}
                ${blank.length ? `
                <p class="text-xs font-bold text-stone-600 mb-2">まだ回答していない人</p>
                <div class="flex flex-wrap gap-2 mb-4">${blank.map((a) => chip(a, false)).join('')}</div>` : ''}
                ${done.length ? `
                <p class="text-xs font-bold text-stone-600 mb-2">回答済みの人（変更する場合）</p>
                <div class="flex flex-wrap gap-2 mb-4">${done.map((a) => chip(a, true)).join('')}</div>` : ''}
                <p class="text-xs font-bold text-stone-600 pt-3 mb-2 border-t border-stone-200">一覧に名前がない人</p>
                <div class="flex gap-2">
                    <button type="button" id="pickNew" class="flex-1 min-h-[48px] bg-[#7B2C3A] text-white text-base font-bold rounded-md hover:bg-[#5A1F29] transition">新しく回答する</button>
                    <button type="button" id="pickCancel" class="bg-stone-200 px-5 rounded-md font-bold text-stone-700 hover:bg-stone-300 transition">閉じる</button>
                </div>
            </div>`;
        answerForm.dataset.view = 'chooser';
        answerForm.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
            editAnswer(b.getAttribute('data-pick'), { claim: true });
        }));
        const search = answerForm.querySelector('#pickSearch');
        if (search) {
            search.addEventListener('input', () => {
                const q = search.value.trim().toLowerCase();
                answerForm.querySelectorAll('.pick-chip').forEach((b) => { b.classList.toggle('hidden', !!q && !b.textContent.toLowerCase().includes(q)); });
            });
        }
        answerForm.querySelector('#pickNew').addEventListener('click', () => openAnswerForm());
        answerForm.querySelector('#pickCancel').addEventListener('click', closeAnswerForm);
        answerForm.classList.remove('hidden');
        updateAnswerButton();
        answerForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function openAnswerForm(answer = null, { claim = false } = {}) {
        editingId = answer ? answer.id : null;
        claiming = claim;
        answerForm.dataset.view = 'form';
        const values = (answer && answer.answers) || {};
        answerForm.innerHTML = `
            <div class="space-y-3 text-sm max-w-xl mx-auto">
                <p class="text-base font-bold text-[#7B2C3A]">${answer ? (claim && !hasMarks(answer) ? `${escapeHTML(displayName(answer))} さんの日程を回答` : `${escapeHTML(displayName(answer))} さんの回答を変更`) : '日程を回答する'}</p>
                <div class="grid grid-cols-2 gap-3">
                    <input type="text" id="ansLastName" name="${randomName()}" autocomplete="new-password" maxlength="100" class="w-full border border-stone-300 p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white rounded-md" placeholder="姓" value="${escapeHTML(answer ? splitName(answer).lastName : '')}">
                    <input type="text" id="ansFirstName" name="${randomName()}" autocomplete="new-password" maxlength="100" class="w-full border border-stone-300 p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white rounded-md" placeholder="名" value="${escapeHTML(answer ? splitName(answer).firstName : '')}">
                </div>
                <p class="text-xs text-stone-500 -mt-1">※〇△×は未選択のままでも登録できます（幹事がまとめて名前を追加する場合など）。</p>
                <div class="bg-white border border-stone-200 rounded-md divide-y divide-stone-100">
                    ${candidates.map((c) => `
                        <div class="flex items-center justify-between gap-2 px-2 py-1.5" data-cand="${escapeHTML(c.id)}" data-value="${escapeHTML(values[c.id] || '')}">
                            <span class="font-bold text-stone-700 text-sm">${escapeHTML(formatCandidate(c))}</span>
                            <div class="flex gap-1 shrink-0">
                                ${['o', 't', 'x'].map((v) => `<button type="button" data-v="${v}" class="${ansBtnBase} ${values[c.id] === v ? ansBtnOn : ansBtnOff}" aria-label="${TO_RSVP_STATUS[v]}">${SYMBOLS[v]}</button>`).join('')}
                            </div>
                        </div>`).join('')}
                </div>
                <input type="text" id="ansComment" name="${randomName()}" autocomplete="new-password" maxlength="1000" class="w-full border border-stone-300 p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white rounded-md" placeholder="コメント（任意）" value="${escapeHTML(answer ? answer.comment || '' : '')}">
                <div class="flex gap-2">
                    <button id="ansSubmitBtn" type="button" class="flex-1 bg-[#7B2C3A] text-white font-bold py-2.5 rounded-md hover:bg-[#5A1F29] transition shadow-sm disabled:opacity-60">${answer ? '修正を保存する' : '回答する'}</button>
                    <button id="ansCancelBtn" type="button" class="bg-stone-300 px-4 py-2.5 rounded-md font-bold text-stone-700 hover:bg-stone-400 transition">キャンセル</button>
                </div>
                ${answer ? `<div class="text-right"><button id="ansDeleteBtn" type="button" class="text-xs text-stone-500 hover:text-red-500 transition">この回答を削除する（幹事用）</button></div>` : ''}
            </div>`;
        answerForm.classList.remove('hidden');
        updateAnswerButton();
        answerForm.scrollIntoView({ behavior: 'smooth', block: 'start' });

        answerForm.querySelectorAll('[data-cand]').forEach((row) => {
            row.querySelectorAll('.ans-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    // 同じボタンをもう一度押すと未回答に戻す
                    const v = btn.getAttribute('data-v');
                    const next = row.getAttribute('data-value') === v ? '' : v;
                    row.setAttribute('data-value', next);
                    row.querySelectorAll('.ans-btn').forEach((b) => {
                        const on = b.getAttribute('data-v') === next;
                        b.className = `${ansBtnBase} ${on ? ansBtnOn : ansBtnOff}`;
                    });
                });
            });
        });
        document.getElementById('ansCancelBtn').addEventListener('click', closeAnswerForm);
        document.getElementById('ansSubmitBtn').addEventListener('click', submitAnswer);
        const delBtn = document.getElementById('ansDeleteBtn');
        if (delBtn) delBtn.addEventListener('click', () => deleteAnswer(answer));
        if (!answer) setTimeout(() => document.getElementById('ansLastName')?.focus({ preventScroll: true }), 300);
    }

    // 最新の回答が届いてから、その人の回答フォームを開く（古い控えの内容で上書きしないように）
    async function editAnswer(answerId, options) {
        if (isClosed()) return;
        await live.whenSynced();
        const a = answers.find((x) => x.id === answerId);
        if (a) openAnswerForm(a, options);
    }

    toggleAnswerBtn.addEventListener('click', async () => {
        const formOpen = !answerForm.classList.contains('hidden') && !editingId && !claiming;
        if (formOpen) return closeAnswerForm();
        if (!loaded) await live.whenSynced();
        if (answers.length > 0) openChooser();
        else openAnswerForm();
    });

    // 「あなたの回答」
    function renderMyAnswers(open) {
        const el = document.getElementById('myAnswers');
        const list = answers.filter((a) => mine.has(a.id));
        el.classList.toggle('hidden', list.length === 0);
        if (!list.length) return;
        el.innerHTML = `
            <div class="bg-white border-2 border-[#7B2C3A] rounded-lg px-3 py-2.5">
                <p class="text-xs font-bold text-[#7B2C3A] tracking-wider mb-1">あなたの回答</p>
                ${list.map((a) => {
                    const v = a.answers || {};
                    const ok = candidates.filter((c) => v[c.id] === 'o').map((c) => formatCandidate(c));
                    return `
                    <div class="flex items-center justify-between gap-3 py-1.5">
                        <div class="min-w-0">
                            <div class="font-bold text-[#2B2523]">${escapeHTML(displayName(a))}</div>
                            <p class="text-xs text-stone-600 mt-0.5 break-words">${ok.length ? `〇：${escapeHTML(ok.join('、'))}` : (hasMarks(a) ? '〇の日程はありません' : 'まだ〇△×を付けていません')}</p>
                        </div>
                        ${open ? `<button type="button" data-edit-mine="${escapeHTML(a.id)}" class="shrink-0 min-h-[44px] px-4 text-sm font-bold text-[#7B2C3A] border border-[#7B2C3A] rounded-md hover:bg-[#7B2C3A] hover:text-white transition">変更する</button>` : ''}
                    </div>`;
                }).join('')}
            </div>`;
        el.querySelectorAll('[data-edit-mine]').forEach((b) => b.addEventListener('click', () => {
            editAnswer(b.getAttribute('data-edit-mine'));
        }));
    }

    async function submitAnswer() {
        const lastName = document.getElementById('ansLastName').value.trim();
        const firstName = document.getElementById('ansFirstName').value.trim();
        if (!lastName && !firstName) return showModal('alert', '入力エラー', '姓名のどちらかは入力してください。');
        const values = {};
        answerForm.querySelectorAll('[data-cand]').forEach((row) => {
            const v = row.getAttribute('data-value');
            if (v) values[row.getAttribute('data-cand')] = v;
        });
        const comment = document.getElementById('ansComment').value.trim();

        const btn = document.getElementById('ansSubmitBtn');
        btn.disabled = true;
        btn.textContent = '保存中...';
        try {
            await ensureSignedIn();
            const first = !hasMine();
            if (editingId) {
                await updateDoc(doc(answersRef, editingId), { lastName, firstName, name: deleteField(), answers: values, comment, updatedAt: serverTimestamp() });
                // 一覧から自分の名前を選んで回答した → この端末の「あなた」にする
                if (claiming && first) rememberMine(editingId);
            } else {
                const ref = await addDoc(answersRef, { lastName, firstName, answers: values, comment, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
                // この端末で最初に回答した人だけを「あなた」にする
                if (first) rememberMine(ref.id);
            }
            closeAnswerForm();
            render();
            document.getElementById('answerArea').scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', writeErrorMessage(e, isClosed()));
            btn.disabled = false;
            btn.textContent = editingId ? '修正を保存する' : '回答する';
        }
    }

    async function deleteAnswer(answer) {
        if (!(await ensureAdmin('回答の削除'))) return;
        const ok = await showModal('confirm', '回答の削除', `「${escapeHTML(displayName(answer))}」さんの回答を削除しますか？`);
        if (!ok) return;
        try {
            await deleteDoc(doc(answersRef, answer.id));
            closeAnswerForm();
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '削除に失敗しました。');
        }
    }

    // ------------------------------------------
    // 回答一覧（表）
    // ------------------------------------------
    function render() {
        const open = !isClosed();
        toggleAnswerBtn.classList.toggle('hidden', !open);
        document.getElementById('closedNotice').classList.toggle('hidden', open);
        if (!open && !answerForm.classList.contains('hidden')) closeAnswerForm();
        updateAnswerButton();
        renderMyAnswers(open);

        document.getElementById('answerCount').textContent = `回答 ${answers.length}人`;

        const stats = candidates.map((c) => {
            const s = { o: 0, t: 0, x: 0 };
            answers.forEach((a) => { const v = (a.answers || {})[c.id]; if (s[v] !== undefined) s[v]++; });
            return s;
        });
        const bestO = Math.max(0, ...stats.map((s) => s.o));

        // 日程と〇△×の数は横スクロールしても固定し、名前の列だけがスクロールする
        // （left の値は、左にある固定列の幅の合計）
        const cell = "border-b border-r border-stone-200 text-center align-middle";
        const th = `${cell} px-1 py-1.5 font-bold text-stone-600 bg-[#F4F1EA]`;
        const td = `${cell} px-1 py-2`;
        const fixed = [
            "sticky left-0 z-10 w-[5.5rem] min-w-[5.5rem] max-w-[5.5rem] md:w-[7rem] md:min-w-[7rem] md:max-w-[7rem]",
            "sticky left-[5.5rem] md:left-[7rem] z-10 w-9 min-w-[2.25rem] md:w-12 md:min-w-[3rem]",
            "sticky left-[7.75rem] md:left-[10rem] z-10 w-9 min-w-[2.25rem] md:w-12 md:min-w-[3rem]",
            "sticky left-[10rem] md:left-[13rem] z-10 w-9 min-w-[2.25rem] md:w-12 md:min-w-[3rem] border-r-2 border-r-stone-300",
        ];
        // 名前の列：コメントがある人は少し広くする
        const nameCol = (a) => (a.comment ? "min-w-[5rem] max-w-[6rem] md:min-w-[6.5rem] md:max-w-[8rem]" : "min-w-[3.5rem] max-w-[5rem] md:min-w-[4.5rem] md:max-w-[6rem]");

        const header = `
            <tr>
                <th class="${th} ${fixed[0]}">日程</th>
                <th class="${th} ${fixed[1]}">${svgMaru.replace('text-emerald-700', 'text-stone-500')}</th>
                <th class="${th} ${fixed[2]}">${svgSankaku.replace('text-amber-600', 'text-stone-500')}</th>
                <th class="${th} ${fixed[3]}">${svgBatsu.replace('text-rose-600', 'text-stone-500')}</th>
                ${answers.map((a) => `
                    <th class="${th} ${nameCol(a)}">
                        <button type="button" data-edit="${escapeHTML(a.id)}" class="w-full line-clamp-2 break-all leading-snug text-[#7B2C3A] ${open ? 'hover:underline underline-offset-2' : 'cursor-default'}" title="${escapeHTML(displayName(a))}">${mine.has(a.id) ? '<span class="block text-xs leading-tight font-bold text-white bg-[#7B2C3A] rounded px-1 mx-auto w-fit mb-0.5">あなた</span>' : ''}${escapeHTML(displayName(a))}</button>
                    </th>`).join('')}
            </tr>`;

        const count = (n) => `${n}<span class="text-xs ml-px">人</span>`;

        const rows = candidates.map((c, i) => {
            const s = stats[i];
            const isBest = bestO > 0 && s.o === bestO;
            const isDecided = decided && c.id === decided.id;
            const rowBg = isDecided ? 'bg-[#F4F1EA]' : (isBest ? 'bg-emerald-50' : 'bg-white');
            const [m, d] = c.date.split('-').slice(1).map((x) => parseInt(x, 10));
            return `
                <tr>
                    <td class="${td} ${fixed[0]} ${rowBg} font-bold text-stone-700 leading-tight">
                        <div class="whitespace-nowrap">${m}/${d}(${escapeHTML(weekdayJa(c.date))})</div>
                        ${c.startTime ? `<div class="whitespace-nowrap">${escapeHTML(c.startTime)}〜</div>` : ''}
                        ${isDecided ? '<div class="mt-0.5"><span class="text-xs text-white bg-[#7B2C3A] px-1 rounded-md">決定</span></div>' : ''}
                        ${decideMode ? `<button type="button" data-decide="${escapeHTML(c.id)}" class="mt-1 text-xs font-bold text-white bg-[#7B2C3A] hover:bg-[#5A1F29] px-1.5 py-0.5 rounded-md transition whitespace-nowrap">この日に決定</button>` : ''}
                    </td>
                    <td class="${td} ${fixed[1]} ${rowBg} text-stone-700 ${isBest ? 'font-bold' : ''}">${count(s.o)}</td>
                    <td class="${td} ${fixed[2]} ${rowBg} text-stone-700">${count(s.t)}</td>
                    <td class="${td} ${fixed[3]} ${rowBg} text-stone-700">${count(s.x)}</td>
                    ${answers.map((a) => {
                        const v = (a.answers || {})[c.id];
                        return `<td class="${td} ${rowBg}">${TABLE_SYMBOLS[v] || '<span class="text-stone-300">-</span>'}</td>`;
                    }).join('')}
                </tr>`;
        }).join('');

        // コメントの行（長いコメントは途中まで表示し、押すと全文を表示）
        const hasComments = answers.some((a) => a.comment);
        const commentRow = hasComments ? `
            <tr>
                <td class="${td} ${fixed[0]} bg-[#F4F1EA] font-bold text-stone-600">コメント</td>
                <td class="${td} ${fixed[1]} bg-white"></td>
                <td class="${td} ${fixed[2]} bg-white"></td>
                <td class="${td} ${fixed[3]} bg-white"></td>
                ${answers.map((a) => `
                    <td class="${td} bg-white ${nameCol(a)}">
                        ${a.comment ? `<button type="button" data-comment="${escapeHTML(a.id)}" class="w-full text-xs text-stone-600 leading-snug line-clamp-5 break-all text-center">${escapeHTML(a.comment)}</button>` : ''}
                    </td>`).join('')}
            </tr>` : '';

        // ---- スマホ用：縦に参加者・横に日程（名前の列は固定、日程が多いときは横にスクロール） ----
        const mHead = `${cell} px-1 py-1.5 font-bold text-stone-600 bg-[#F4F1EA]`;
        const mName = "sticky left-0 z-10 w-[6.5rem] min-w-[6.5rem] max-w-[6.5rem] border-r-2 border-r-stone-300";
        const colBg = (c, i) => {
            if (decided && c.id === decided.id) return 'bg-[#F4F1EA]';
            return bestO > 0 && stats[i].o === bestO ? 'bg-emerald-50' : 'bg-white';
        };
        const mobileTable = `
            <table class="text-xs border-separate border-spacing-0 min-w-full [&_tr>*:last-child]:border-r-0 [&_tbody_tr:last-child_td]:border-b-0">
                <thead>
                    <tr>
                        <th class="${mHead} ${mName}">参加者</th>
                        ${candidates.map((c) => {
                            const [m, d] = c.date.split('-').slice(1).map((x) => parseInt(x, 10));
                            const isDecided = decided && c.id === decided.id;
                            return `
                            <th class="${mHead} min-w-[4.5rem] font-normal leading-tight">
                                <div class="whitespace-nowrap">${m}/${d}(${escapeHTML(weekdayJa(c.date))})</div>
                                ${c.startTime ? `<div class="whitespace-nowrap">${escapeHTML(c.startTime)}〜</div>` : ''}
                                ${isDecided ? '<div class="mt-0.5"><span class="text-xs font-bold text-white bg-[#7B2C3A] px-1 rounded-md">決定</span></div>' : ''}
                                ${decideMode ? `<button type="button" data-decide="${escapeHTML(c.id)}" class="mt-1 text-xs font-bold text-[#7B2C3A] bg-white border border-[#7B2C3A] hover:bg-[#7B2C3A] hover:text-white px-1.5 py-0.5 rounded-md transition whitespace-nowrap">決定する</button>` : ''}
                            </th>`;
                        }).join('')}
                    </tr>
                    <tr>
                        <th class="${mHead} ${mName} font-normal text-xs">集計</th>
                        ${candidates.map((c, i) => `
                            <th class="${cell} px-1 py-1 ${colBg(c, i)} font-normal leading-tight">
                                <div class="font-bold text-emerald-700 whitespace-nowrap">〇${stats[i].o}</div>
                                <div class="text-xs text-stone-500 whitespace-nowrap">△${stats[i].t} ×${stats[i].x}</div>
                            </th>`).join('')}
                    </tr>
                </thead>
                <tbody>
                    ${answers.map((a) => `
                        <tr>
                            <td class="${td} ${mName} bg-[#F4F1EA]">
                                <button type="button" data-edit="${escapeHTML(a.id)}" class="w-full line-clamp-2 break-all leading-snug font-bold text-[#7B2C3A] ${open ? 'hover:underline underline-offset-2' : 'cursor-default'}" title="${escapeHTML(displayName(a))}">${mine.has(a.id) ? '<span class="block text-xs leading-tight font-bold text-white bg-[#7B2C3A] rounded px-1 mx-auto w-fit mb-0.5">あなた</span>' : ''}${escapeHTML(displayName(a))}</button>
                                ${a.comment ? `<button type="button" data-comment="${escapeHTML(a.id)}" class="w-full mt-0.5 text-xs text-stone-500 leading-snug line-clamp-2 break-all">${escapeHTML(a.comment)}</button>` : ''}
                            </td>
                            ${candidates.map((c, i) => {
                                const v = (a.answers || {})[c.id];
                                return `<td class="${td} ${colBg(c, i)}">${TABLE_SYMBOLS[v] || '<span class="text-stone-300">-</span>'}</td>`;
                            }).join('')}
                        </tr>`).join('')}
                </tbody>
            </table>`;

        tableContainer.innerHTML = `
            <div class="md:hidden">${mobileTable}</div>
            <table class="hidden md:table text-xs md:text-sm border-separate border-spacing-0 min-w-full [&_tr>*:last-child]:border-r-0 [&_tbody_tr:last-child_td]:border-b-0">
                <thead>${header}</thead>
                <tbody>${rows}${commentRow}</tbody>
            </table>
            ${answers.length === 0 ? '<div class="text-center text-stone-500 text-xs py-4 border-t border-stone-200">まだ回答がありません</div>' : ''}`;

        tableContainer.querySelectorAll('[data-comment]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const a = answers.find((x) => x.id === btn.getAttribute('data-comment'));
                if (a) showModal('alert', `${displayName(a)}さんのコメント`, `<div class="whitespace-pre-wrap break-words">${escapeHTML(a.comment)}</div>`);
            });
        });

        tableContainer.querySelectorAll('[data-edit]').forEach((btn) => {
            btn.addEventListener('click', () => {
                editAnswer(btn.getAttribute('data-edit'));
            });
        });
        tableContainer.querySelectorAll('[data-decide]').forEach((btn) => {
            btn.addEventListener('click', () => decide(btn.getAttribute('data-decide')));
        });
    }

    let loaded = false;
    const live = liveList(id, 'answers', (list) => {
        loaded = true;
        const t = (a) => (a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : Date.now());
        answers = [...list].sort((a, b) => t(a) - t(b));
        render();
    }, () => {
        if (loaded) return;
        tableContainer.innerHTML = `<div class="text-center text-rose-500 text-xs py-6">回答の読み込みに失敗しました。ページを再読み込みしてください。</div>`;
    });

    // 締切時刻をまたいだら表示を切り替える
    if (eventData.deadlineAt && !isClosed()) {
        const msLeft = eventData.deadlineAt.toDate().getTime() - Date.now();
        if (msLeft < 2 ** 31 - 1) liveTimeout(render, msLeft + 1000);
    }

    // ------------------------------------------
    // 日程の決定・取り消し
    // ------------------------------------------
    const decideBtn = document.getElementById('decideBtn');
    decideBtn.addEventListener('click', async () => {
        if (!decideMode && !(await ensureAdmin('日程の決定'))) return;
        decideMode = !decideMode;
        decideBtn.textContent = decideMode ? 'やめる' : (decided ? '決定した日程を変更する（幹事用）' : '日程を決定する（幹事用）');
        render();
        if (decideMode) tableContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    async function decide(candId) {
        const c = candidates.find((x) => x.id === candId);
        if (!c) return;
        const ok = await showModal('confirm', '日程の決定', `<b>${escapeHTML(formatCandidate(c, { long: true }))}</b> に決定しますか？<br><span class="text-xs text-stone-500">（あとから取り消し・変更できます）</span>`);
        if (!ok) return;
        try {
            await updateDoc(eventRef, {
                decidedId: c.id, date: c.date, startTime: c.startTime || '', endTime: '',
                updatedAt: serverTimestamp(),
            });
            reloadFresh(id);
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '保存に失敗しました。もう一度お試しください。');
        }
    }

    const undoBtn = document.getElementById('undoDecideBtn');
    if (undoBtn) {
        undoBtn.addEventListener('click', async () => {
            if (!(await ensureAdmin('決定の取り消し'))) return;
            const ok = await showModal('confirm', '決定の取り消し', '日程の決定を取り消して、調整中に戻しますか？');
            if (!ok) return;
            try {
                await updateDoc(eventRef, { decidedId: '', date: '', startTime: '', endTime: '', updatedAt: serverTimestamp() });
                reloadFresh(id);
            } catch (e) {
                console.error(e);
                await showModal('alert', 'エラー', '保存に失敗しました。もう一度お試しください。');
            }
        });
    }

    // ------------------------------------------
    // 出欠確認ページへの切り替え
    // 回答をそのまま名簿にして（決定日の〇△×を出欠に）、日程調整の回答は削除する
    // ------------------------------------------
    const toRsvpBtn = document.getElementById('toRsvpBtn');
    if (toRsvpBtn) {
        toRsvpBtn.addEventListener('click', async () => {
            if (!(await ensureAdmin('出欠確認に切り替える'))) return;
            // 名簿に移すのは最新の回答（届いていないと、回答が抜け落ちてしまう）
            if (!(await live.whenSynced())) return showModal('alert', 'エラー', '通信エラーが発生しました。もう一度お試しください。');
            const ok = await showModal('confirm', '出欠確認に切り替える',
                `回答した${answers.length}人を名簿に入れて、出欠確認ページに切り替えます。<br>
                 <span class="text-xs text-stone-500">（日程調整の表は見られなくなります。この操作は元に戻せません）</span>`);
            if (!ok) return;

            toRsvpBtn.disabled = true;
            toRsvpBtn.textContent = '切り替え中...';
            try {
                await convertToRsvp();
                await showModal('alert', '切り替えました', '出欠確認ページに切り替えました。<br>場所・参加費・お店などは「編集」から追加できます。');
                reloadFresh(id);
            } catch (e) {
                console.error(e);
                await showModal('alert', 'エラー', '切り替えに失敗しました。もう一度お試しください。');
                toRsvpBtn.disabled = false;
                toRsvpBtn.textContent = '出欠確認に切り替える（幹事用）';
            }
        });
    }

    async function convertToRsvp() {
        const rsvpsRef = collection(db, "events", id, "rsvps");
        const ops = [];
        answers.forEach((a, i) => {
            const v = (a.answers || {})[decided.id];
            ops.push((b) => b.set(doc(rsvpsRef), {
                ...splitName(a),
                gender: '',
                category: '',
                status: TO_RSVP_STATUS[v] || '-',
                comment: a.comment || '',
                order: i,
                createdAt: serverTimestamp(),
            }));
        });
        answers.forEach((a) => ops.push((b) => b.delete(doc(answersRef, a.id))));
        ops.push((b) => b.update(eventRef, {
            type: 'rsvp',
            date: decided.date,
            startTime: decided.startTime || '',
            endTime: '',
            categories: [],
            deadline: '',
            deadlineAt: null,
            expireAt: computeExpireAt(decided.date),
            candidates: deleteField(),
            decidedId: deleteField(),
            updatedAt: serverTimestamp(),
        }));
        // 一括書き込みは500件までなので分割（通常は1回で終わる。切り替えは最後に行う）
        for (let i = 0; i < ops.length; i += 400) {
            const batch = writeBatch(db);
            ops.slice(i, i + 400).forEach((op) => op(batch));
            await batch.commit();
        }
    }

    // ------------------------------------------
    // 編集（イベント名・候補日・締切など）
    // ------------------------------------------
    const displayArea = document.getElementById('eventDisplayArea');
    const editArea = document.getElementById('eventEditArea');

    document.getElementById('editEventBtn').addEventListener('click', async () => {
        if (!(await ensureAdmin('日程調整の編集'))) return;
        editArea.innerHTML = `
            <h2 class="text-base md:text-lg font-bold mb-4 text-[#7B2C3A] flex items-center">${svgEdit} 日程調整の編集</h2>
            ${scheduleFormHTML(eventData)}
            <p class="text-xs text-stone-500 mt-3">※候補日を削除すると、その日への回答は表示されなくなります。</p>
            <div class="flex gap-2 pt-4 w-full min-w-0">
                <button id="saveEditBtn" type="button" class="flex-1 bg-[#7B2C3A] text-white font-bold py-2.5 rounded-md hover:bg-[#5A1F29] transition disabled:opacity-60">保存する</button>
                <button id="cancelEditBtn" type="button" class="bg-stone-300 px-4 py-2.5 rounded-md font-bold text-stone-700 hover:bg-stone-400 transition">キャンセル</button>
            </div>`;
        setupScheduleForm(editArea);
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
        const result = readScheduleForm(editArea);
        if (result.error) return showModal('alert', '入力エラー', result.error);
        const data = result.data;

        // 決定済みの候補が残っていれば日時を合わせ、消されていれば決定を取り消す
        const stillDecided = decided && data.candidates.find((c) => c.id === decided.id);
        if (stillDecided) {
            Object.assign(data, { date: stillDecided.date, startTime: stillDecided.startTime || '' });
        } else if (decided) {
            Object.assign(data, { decidedId: '', date: '', startTime: '', endTime: '' });
        }

        const saveBtn = document.getElementById('saveEditBtn');
        saveBtn.textContent = "保存中...";
        saveBtn.disabled = true;
        try {
            await updateDoc(eventRef, { ...data, updatedAt: serverTimestamp() });
            reloadFresh(id);
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '保存に失敗しました。もう一度お試しください。');
            saveBtn.textContent = "保存する";
            saveBtn.disabled = false;
        }
    }
}
