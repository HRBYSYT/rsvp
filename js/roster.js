// 名簿（新規登録フォーム・絞り込み・一覧・並び替え）
import {
    collection, doc, addDoc, updateDoc, writeBatch, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import Sortable from 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.1/modular/sortable.esm.js';
import { db, ensureSignedIn } from './firebase.js';
import { liveList } from './live.js';
import { escapeHTML, randomName, normalizeStatus, normalizeGender, parseFeeAmount } from './utils.js';
import { showModal, svgSearch, svgDrag, svgMaru, svgSankaku, svgBatsu, svgDash, SKELETON } from './ui.js';

const UNCATEGORIZED = ''; // カテゴリー未設定（または削除済みカテゴリー）の人

// 一覧上で編集できる項目と、保存先のフィールド名
const EDITABLE_FIELDS = {
    'status-dropdown': 'status',
    'comment-input': 'comment',
    'last-name-input': 'lastName',
    'first-name-input': 'firstName',
    'gender-dropdown': 'gender',
    'cat-dropdown': 'category',
};

// closed: 回答締切を過ぎているか（締切が原因のときだけ締切のメッセージを出す）
function writeErrorMessage(e, closed) {
    if (e && e.code === 'permission-denied') {
        return closed
            ? '回答の締切を過ぎているため、保存できませんでした。<br>変更が必要な場合は幹事に連絡してください。'
            : '保存が許可されませんでした。<br>ページを再読み込みして、もう一度お試しください。';
    }
    return '通信エラーが発生しました。電波の良いところでもう一度お試しください。';
}

// root: 名簿を描画する要素
// getAdminMode(): 管理者モード中か / isClosed(): 回答締切を過ぎているか
// fee: 参加費（"3,000円"）。設定されていると集金チェックが使える
// requestAdmin(): 管理用パスワードの確認（集金チェックを始めるとき）
// onData(名簿): 名簿が届くたびに呼ばれる（割り勘のメンバーに使う）
export function setupRoster({ root, eventId, categories, getAdminMode, isClosed, fee = '', requestAdmin, onData = null }) {
    const hasCategories = categories.length > 0;
    const feeAmount = parseFeeAmount(fee);
    let collectMode = false; // 集金チェック中（管理者のみ）
    const rsvpsRef = collection(db, "events", eventId, "rsvps");

    let rsvpDataList = [];
    let loaded = false; // 名簿が（控えも含めて）1度でも届いたか
    let listSortable = null;
    let pendingRender = false;
    let isDragging = false;

    root.innerHTML = `
        <div id="regArea" class="mb-6">
            <div id="myAnswers" class="hidden mb-3"></div>
            <button id="toggleRegBtn" type="button" class="block w-full md:w-auto md:min-w-[20rem] mx-auto bg-[#7B2C3A] text-white text-base font-bold px-8 py-3.5 rounded-md shadow-md hover:bg-[#5A1F29] transition tracking-widest">出欠を回答する</button>
            <p id="closedNotice" class="hidden text-center text-sm font-bold text-stone-600 bg-stone-100 border border-stone-200 rounded-md py-3">回答は締め切られました</p>
        </div>

        <form id="registrationForm" autocomplete="off" onsubmit="return false;" class="mb-8 bg-[#F4F1EA] p-4 md:p-5 border border-stone-200 rounded-md hidden scroll-mt-4"></form>

        <div class="section-title">
            <h2>名簿</h2>
            <span id="rosterTotal" class="text-sm font-bold text-stone-600"></span>
        </div>
        <div id="summaryArea" class="grid grid-cols-3 gap-2 mb-3"></div>

        <!-- 絞り込み・検索（人数が多いときに使う。少ないうちは閉じておく） -->
        <details id="filterBox" class="group mb-3 rounded-lg border border-stone-200 bg-white">
            <summary class="flex items-center justify-between gap-2 cursor-pointer select-none list-none px-3 min-h-[44px] text-sm font-bold text-stone-700 [&::-webkit-details-marker]:hidden">
                <span class="flex items-center gap-1.5">${svgSearch}絞り込み・検索<span id="filterState" class="font-normal text-[#7B2C3A]"></span></span>
                <span class="text-[#7B2C3A] text-lg leading-none transition-transform group-open:rotate-45" aria-hidden="true">＋</span>
            </summary>
            <div class="px-3 pb-3 pt-1 border-t border-stone-100 space-y-3">
                <div class="relative">
                    <input type="text" id="searchName" name="${randomName()}" autocomplete="off" class="w-full border border-stone-300 rounded-md p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white transition pr-9" placeholder="名前で検索">
                    <div class="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2.5 text-stone-500">${svgSearch}</div>
                </div>
                <div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-stone-700 font-bold">
                    <span class="text-xs text-stone-500 font-normal w-full">性別</span>
                    <label class="flex items-center gap-1.5 min-h-[32px] cursor-pointer"><input type="checkbox" class="gender-filter w-4 h-4 accent-[#7B2C3A]" value="男" checked> 男</label>
                    <label class="flex items-center gap-1.5 min-h-[32px] cursor-pointer"><input type="checkbox" class="gender-filter w-4 h-4 accent-[#7B2C3A]" value="女" checked> 女</label>
                    <label class="flex items-center gap-1.5 min-h-[32px] cursor-pointer"><input type="checkbox" class="gender-filter w-4 h-4 accent-[#7B2C3A]" value="その他" checked> その他・未設定</label>
                </div>
                ${hasCategories ? `
                <div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-stone-700 font-bold">
                    <span class="text-xs text-stone-500 font-normal w-full">カテゴリー</span>
                    ${categories.map((c) => `
                        <label class="flex items-center gap-1.5 min-h-[32px] cursor-pointer"><input type="checkbox" class="cat-filter w-4 h-4 accent-[#7B2C3A]" value="${escapeHTML(c)}" checked> ${escapeHTML(c)}</label>
                    `).join('')}
                    <label id="uncatFilterLabel" class="hidden flex items-center gap-1.5 min-h-[32px] cursor-pointer text-stone-600"><input type="checkbox" class="cat-filter w-4 h-4 accent-[#7B2C3A]" value="${UNCATEGORIZED}" checked> 未設定</label>
                </div>
                ` : ''}
            </div>
        </details>

        <div id="collectArea" class="hidden mb-3 px-3 py-2.5 bg-white border border-stone-200 rounded-lg text-sm">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div id="collectSummary" class="font-bold text-stone-600"></div>
                <button id="collectBtn" type="button" class="min-h-[40px] px-3.5 text-sm font-bold rounded-md border border-[#7B2C3A] text-[#7B2C3A] hover:bg-[#7B2C3A] hover:text-white transition whitespace-nowrap">集金チェック（幹事用）</button>
            </div>
            <label id="unpaidOnlyLabel" class="hidden mt-2 flex items-center gap-1.5 cursor-pointer text-stone-600 font-bold select-none w-fit">
                <input type="checkbox" id="unpaidOnly" class="accent-[#7B2C3A]"> 参加（〇）で未集金の人だけ表示
            </label>
        </div>

        <p id="editNotice" class="text-xs text-stone-500 mb-1.5 pl-1 leading-snug"></p>

        <form id="rsvpListForm" autocomplete="off" onsubmit="return false;" class="bg-white rounded-md shadow-sm border border-stone-200 overflow-hidden">
            <div id="rsvpListContainer" class="w-full"></div>
        </form>
    `;

    const listContainer = root.querySelector('#rsvpListContainer');
    const summaryArea = root.querySelector('#summaryArea');
    const regForm = root.querySelector('#registrationForm');
    const toggleRegBtn = root.querySelector('#toggleRegBtn');
    const myAnswersEl = root.querySelector('#myAnswers');

    const canAnswer = () => getAdminMode() || !isClosed();
    const effectiveCategory = (data) => (hasCategories && categories.includes(data.category) ? data.category : UNCATEGORIZED);

    // ------------------------------------------
    // この端末で回答した人（「あなたの回答」として表示する）
    // ログインが無いので、回答した端末のブラウザに名簿のIDを覚えておく
    // ------------------------------------------
    const mineKey = `rsvp-mine-${eventId}`;
    const loadMine = () => {
        try { return new Set(JSON.parse(localStorage.getItem(mineKey) || '[]')); } catch (e) { return new Set(); }
    };
    let mine = loadMine();
    const rememberMine = (id) => {
        mine.add(id);
        try { localStorage.setItem(mineKey, JSON.stringify([...mine])); } catch (e) { /* 保存できなくても回答はできる */ }
    };
    const fullName = (d) => `${d.lastName || ''} ${d.firstName || ''}`.trim() || '（名前なし）';

    // ------------------------------------------
    // 回答フォーム（新規・変更で共通）
    // ------------------------------------------
    const STATUS_CHOICES = [
        { value: '〇', label: '参加', icon: svgMaru },
        { value: '△', label: '未定', icon: svgSankaku },
        { value: '×', label: '欠席', icon: svgBatsu },
    ];
    const GENDER_CHOICES = ['男', '女', 'その他'];
    const bigIcon = (svg) => svg.replace('w-4 h-4', 'w-6 h-6');
    const choiceBase = "border-2 rounded-md transition select-none";
    const choiceOff = "border-stone-200 bg-white text-stone-600 hover:border-stone-400";
    const choiceOn = "border-[#7B2C3A] bg-[#FBF3F0] text-[#7B2C3A]";
    let editingId = null;
    let claiming = false; // 名簿にある名前を選んで回答中（保存したらその人を「あなた」にする）

    function closeRegForm() {
        regForm.classList.add('hidden');
        regForm.innerHTML = '';
        regForm.dataset.view = '';
        editingId = null;
        claiming = false;
        updateRegButton();
    }

    // 「名簿にあなたの名前はありますか？」
    // 幹事が先に名前を入れている場合、新しく追加せずに自分の名前を選んで回答してもらう
    function openChooser() {
        editingId = null;
        claiming = false;
        const unanswered = rsvpDataList.filter((d) => normalizeStatus(d.status) === '-');
        const answered = rsvpDataList.filter((d) => normalizeStatus(d.status) !== '-');
        const chip = (d, muted) => `<button type="button" data-pick="${d.id}" class="pick-chip min-h-[44px] px-3.5 rounded-md border-2 ${muted ? 'border-stone-200 text-stone-600' : 'border-[#E9CFC9] text-[#2B2523]'} bg-white text-sm font-bold hover:border-[#7B2C3A] transition">${escapeHTML(fullName(d))}</button>`;
        regForm.innerHTML = `
            <div class="max-w-xl mx-auto">
                <p class="text-base font-bold text-[#7B2C3A]">名簿にあなたの名前はありますか？</p>
                <p class="text-sm text-stone-600 mt-1 mb-4">幹事が名前を入れてくれている場合は、自分の名前を選んで回答してください。</p>
                ${rsvpDataList.length > 15 ? `<input type="text" id="pickSearch" name="${randomName()}" autocomplete="off" class="w-full border border-stone-300 rounded-md p-2.5 text-base mb-3 focus:outline-none focus:border-[#7B2C3A] bg-white" placeholder="名前で探す">` : ''}
                ${unanswered.length ? `
                <p class="text-xs font-bold text-stone-600 mb-2">まだ回答していない人</p>
                <div class="flex flex-wrap gap-2 mb-4">${unanswered.map((d) => chip(d, false)).join('')}</div>` : ''}
                ${answered.length ? `
                <p class="text-xs font-bold text-stone-600 mb-2">回答済みの人（変更する場合）</p>
                <div class="flex flex-wrap gap-2 mb-4">${answered.map((d) => chip(d, true)).join('')}</div>` : ''}
                <p class="text-xs font-bold text-stone-600 pt-3 mb-2 border-t border-stone-200">名簿に名前がない人</p>
                <div class="flex gap-2">
                    <button type="button" id="pickNew" class="flex-1 min-h-[48px] bg-[#7B2C3A] text-white text-base font-bold rounded-md hover:bg-[#5A1F29] transition">新しく回答する</button>
                    <button type="button" id="pickCancel" class="bg-stone-200 px-5 rounded-md font-bold text-stone-700 hover:bg-stone-300 transition">閉じる</button>
                </div>
            </div>`;
        regForm.dataset.view = 'chooser';
        regForm.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
            editRow(b.getAttribute('data-pick'), { claim: true });
        }));
        const search = regForm.querySelector('#pickSearch');
        if (search) {
            search.addEventListener('input', () => {
                const q = search.value.trim().toLowerCase();
                regForm.querySelectorAll('.pick-chip').forEach((b) => { b.classList.toggle('hidden', !!q && !b.textContent.toLowerCase().includes(q)); });
            });
        }
        regForm.querySelector('#pickNew').addEventListener('click', () => openRegForm());
        regForm.querySelector('#pickCancel').addEventListener('click', closeRegForm);
        regForm.classList.remove('hidden');
        updateRegButton();
        regForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function openRegForm(data = null, { claim = false } = {}) {
        editingId = data ? data.id : null;
        claiming = claim;
        regForm.dataset.view = 'form';
        const status = data ? normalizeStatus(data.status) : '';
        const gender = data && GENDER_CHOICES.includes(data.gender) ? data.gender : '';
        const label = "block text-sm font-bold text-stone-700 mb-1.5";
        const opt = '<span class="text-xs font-normal text-stone-500 ml-1">任意</span>';
        regForm.innerHTML = `
            <div class="space-y-5 max-w-xl mx-auto">
                <p class="text-base font-bold text-[#7B2C3A]">${data ? (claim && normalizeStatus(data.status) === '-' ? `${escapeHTML(fullName(data))} さんの出欠を回答` : `${escapeHTML(fullName(data))} さんの回答を変更`) : '出欠を回答する'}</p>
                <div>
                    <span class="${label}">お名前 <span class="text-[#7B2C3A]">*</span></span>
                    <div class="grid grid-cols-2 gap-3">
                        <input type="text" id="regLastName" name="${randomName()}" autocomplete="new-password" maxlength="100" class="w-full border border-stone-300 rounded-md p-2.5 text-base focus:outline-none focus:border-[#7B2C3A] bg-white" placeholder="姓" value="${escapeHTML(data ? data.lastName || '' : '')}">
                        <input type="text" id="regFirstName" name="${randomName()}" autocomplete="new-password" maxlength="100" class="w-full border border-stone-300 rounded-md p-2.5 text-base focus:outline-none focus:border-[#7B2C3A] bg-white" placeholder="名" value="${escapeHTML(data ? data.firstName || '' : '')}">
                    </div>
                </div>
                <div>
                    <span class="${label}">出欠 <span class="text-[#7B2C3A]">*</span></span>
                    <div class="grid grid-cols-3 gap-2" role="radiogroup" aria-label="出欠">
                        ${STATUS_CHOICES.map((c) => `
                            <button type="button" role="radio" aria-checked="${status === c.value}" data-status="${c.value}" class="reg-status ${choiceBase} ${status === c.value ? choiceOn : choiceOff} h-16 flex flex-col items-center justify-center gap-1">
                                ${bigIcon(c.icon)}<span class="text-sm font-bold">${c.label}</span>
                            </button>`).join('')}
                    </div>
                </div>
                <div>
                    <span class="${label}">性別${opt}</span>
                    <div class="flex gap-2" role="radiogroup" aria-label="性別">
                        ${GENDER_CHOICES.map((g) => `
                            <button type="button" role="radio" aria-checked="${gender === g}" data-gender="${g}" class="reg-gender ${choiceBase} ${gender === g ? choiceOn : choiceOff} min-h-[44px] px-4 text-sm font-bold">${g}</button>`).join('')}
                    </div>
                </div>
                ${hasCategories ? `
                <div>
                    <label for="regCategory" class="${label}">カテゴリー</label>
                    <select id="regCategory" class="w-full border border-stone-300 p-2.5 text-base focus:outline-none focus:border-[#7B2C3A] bg-white rounded-md">
                        ${categories.map((c, i) => `<option value="${escapeHTML(c)}" ${(data ? effectiveCategory(data) === c : i === 0) ? 'selected' : ''}>${escapeHTML(c)}</option>`).join('')}
                    </select>
                </div>` : ''}
                <div>
                    <label for="regGuestComment" class="${label}">コメント${opt}</label>
                    <input type="text" id="regGuestComment" name="${randomName()}" autocomplete="new-password" maxlength="1000" class="w-full border border-stone-300 rounded-md p-2.5 text-base focus:outline-none focus:border-[#7B2C3A] bg-white" placeholder="例：30分ほど遅れます" value="${escapeHTML(data ? data.comment || '' : '')}">
                </div>
                <div class="flex gap-2">
                    <button id="submitBtn" type="button" class="flex-1 bg-[#7B2C3A] text-white text-base font-bold py-3 rounded-md hover:bg-[#5A1F29] transition shadow-sm disabled:opacity-60">${data ? '変更を保存する' : '回答する'}</button>
                    <button id="cancelRegBtn" type="button" class="bg-stone-200 px-5 py-3 rounded-md font-bold text-stone-700 hover:bg-stone-300 transition">閉じる</button>
                </div>
            </div>`;
        regForm.dataset.status = status;
        regForm.dataset.gender = gender;

        // 〇△× と性別：もう一度押すと選択を外す
        const bindChoices = (selector, attr, key) => {
            regForm.querySelectorAll(selector).forEach((btn) => {
                btn.addEventListener('click', () => {
                    const v = btn.getAttribute(attr);
                    regForm.dataset[key] = regForm.dataset[key] === v ? '' : v;
                    regForm.querySelectorAll(selector).forEach((b) => {
                        const on = b.getAttribute(attr) === regForm.dataset[key];
                        b.setAttribute('aria-checked', String(on));
                        b.className = b.className.replace(on ? choiceOff : choiceOn, on ? choiceOn : choiceOff);
                    });
                });
            });
        };
        bindChoices('.reg-status', 'data-status', 'status');
        bindChoices('.reg-gender', 'data-gender', 'gender');

        regForm.querySelector('#cancelRegBtn').addEventListener('click', closeRegForm);
        regForm.querySelector('#submitBtn').addEventListener('click', submitRegForm);
        regForm.classList.remove('hidden');
        updateRegButton();
        regForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (!data) setTimeout(() => regForm.querySelector('#regLastName')?.focus({ preventScroll: true }), 300);
    }

    async function submitRegForm() {
        const lastName = regForm.querySelector('#regLastName').value.trim();
        const firstName = regForm.querySelector('#regFirstName').value.trim();
        if (!lastName && !firstName) return showModal('alert', '入力エラー', '姓名のどちらかは入力してください。');
        // 幹事がまとめて名前だけ追加する場合（管理者モード）は、出欠が未選択でもよい
        const status = regForm.dataset.status || (getAdminMode() ? '-' : '');
        if (!status) return showModal('alert', '入力エラー', '「参加」「未定」「欠席」のどれかを選んでください。');

        const catEl = regForm.querySelector('#regCategory');
        const values = {
            lastName,
            firstName,
            gender: regForm.dataset.gender || '',
            category: catEl ? catEl.value : '',
            status,
            comment: regForm.querySelector('#regGuestComment').value.trim(),
        };

        const btn = regForm.querySelector('#submitBtn');
        const original = btn.textContent;
        btn.textContent = "保存中...";
        btn.disabled = true;
        try {
            await ensureSignedIn();
            if (editingId) {
                await updateDoc(doc(rsvpsRef, editingId), values);
                // 名簿から自分の名前を選んで回答した → この端末の「あなた」にする
                if (claiming && !getAdminMode() && !rsvpDataList.some((d) => mine.has(d.id))) rememberMine(editingId);
            } else {
                const maxOrder = rsvpDataList.reduce((m, r) => (typeof r.order === 'number' && r.order > m ? r.order : m), -1);
                // この端末で最初に回答した人だけを「あなた」にする
                // （幹事がほかの人の分をまとめて入れても、全員が「あなた」にならないように）
                const isFirstAnswer = !rsvpDataList.some((d) => mine.has(d.id));
                const ref = await addDoc(rsvpsRef, { ...values, order: maxOrder + 1, createdAt: serverTimestamp() });
                if (isFirstAnswer && !getAdminMode()) rememberMine(ref.id);
            }
            closeRegForm();
            render();
            root.querySelector('#regArea').scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', writeErrorMessage(e, isClosed()));
            btn.textContent = original;
            btn.disabled = false;
        }
    }

    // 回答ボタンの表示（回答済みなら「ほかの人を追加」に）
    function updateRegButton() {
        const formOpen = !regForm.classList.contains('hidden');
        const hasMine = rsvpDataList.some((d) => mine.has(d.id));
        toggleRegBtn.textContent = formOpen && !editingId && !claiming ? '－ 閉じる' : (hasMine ? '＋ ほかの人の出欠を追加' : '出欠を回答する');
        toggleRegBtn.classList.toggle('bg-[#7B2C3A]', !hasMine);
        toggleRegBtn.classList.toggle('text-white', !hasMine);
        toggleRegBtn.classList.toggle('bg-white', hasMine);
        toggleRegBtn.classList.toggle('text-[#7B2C3A]', hasMine);
        toggleRegBtn.classList.toggle('border-2', hasMine);
        toggleRegBtn.classList.toggle('border-[#7B2C3A]', hasMine);
        toggleRegBtn.classList.toggle('hover:bg-[#5A1F29]', !hasMine);
        toggleRegBtn.classList.toggle('hover:bg-[#FBF3F0]', hasMine);
    }

    // 最新の名簿が届いてから、その人の回答フォームを開く（古い控えの内容で上書きしないように）
    async function editRow(rowId, options) {
        await live.whenSynced();
        const d = rsvpDataList.find((x) => x.id === rowId);
        if (d && canAnswer()) openRegForm(d, options);
    }

    toggleRegBtn.addEventListener('click', async () => {
        const open = !regForm.classList.contains('hidden') && !editingId && !claiming;
        if (open) return closeRegForm();
        if (!loaded) await live.whenSynced();
        // 名簿に誰かいれば、まず「名簿にあなたの名前はありますか？」を出す（管理者モードはすぐ追加）
        if (rsvpDataList.length > 0 && !getAdminMode()) openChooser();
        else openRegForm();
    });

    // 「あなたの回答」
    function renderMyAnswers(editable) {
        const list = rsvpDataList.filter((d) => mine.has(d.id));
        myAnswersEl.classList.toggle('hidden', list.length === 0);
        if (list.length === 0) return;
        const labelOf = { '〇': '参加', '△': '未定', '×': '欠席', '-': '未回答' };
        const iconOf = { '〇': svgMaru, '△': svgSankaku, '×': svgBatsu, '-': svgDash };
        myAnswersEl.innerHTML = `
            <div class="bg-white border-2 border-[#7B2C3A] rounded-md px-3 py-2.5">
                <p class="text-xs font-bold text-[#7B2C3A] tracking-wider mb-1">あなたの回答</p>
                <div class="divide-y divide-stone-100">
                ${list.map((d) => {
                    const st = normalizeStatus(d.status);
                    return `
                    <div class="flex items-center justify-between gap-3 py-1.5">
                        <div class="min-w-0">
                            <div class="flex items-center gap-1.5 font-bold text-stone-800">
                                ${bigIcon(iconOf[st]).replace('w-6 h-6', 'w-5 h-5')}<span>${labelOf[st]}</span>
                                <span class="text-stone-500 font-normal text-sm truncate">${escapeHTML(fullName(d))}</span>
                            </div>
                            ${d.comment ? `<p class="text-xs text-stone-600 mt-0.5 break-words">${escapeHTML(d.comment)}</p>` : ''}
                        </div>
                        ${editable ? `<button type="button" data-edit-mine="${d.id}" class="shrink-0 min-h-[44px] px-4 text-sm font-bold text-[#7B2C3A] border border-[#7B2C3A] rounded-md hover:bg-[#7B2C3A] hover:text-white transition">変更する</button>` : ''}
                    </div>`;
                }).join('')}
                </div>
            </div>`;
        myAnswersEl.querySelectorAll('[data-edit-mine]').forEach((b) => b.addEventListener('click', () => {
            editRow(b.getAttribute('data-edit-mine'));
        }));
    }

    // ------------------------------------------
    // 一覧上での編集（出欠・コメント・管理者による名前などの変更）
    // ------------------------------------------
    root.querySelector('#rsvpListForm').addEventListener('change', async (e) => {
        const rsvpId = e.target.getAttribute('data-id');
        if (!rsvpId) return;
        const cls = Object.keys(EDITABLE_FIELDS).find((c) => e.target.classList.contains(c));
        if (!cls) return;
        const fieldName = EDITABLE_FIELDS[cls];
        const value = fieldName === 'comment' ? e.target.value.trim() : e.target.value;
        try {
            await updateDoc(doc(rsvpsRef, rsvpId), { [fieldName]: value });
        } catch (err) {
            console.error(err);
            await showModal('alert', 'エラー', writeErrorMessage(err, isClosed()));
            render(); // 保存前の内容に戻す
        }
    });

    // ------------------------------------------
    // 集金チェック（チェックできるのは管理者だけ。ルール側でも制限している）
    // ------------------------------------------
    root.querySelector('#collectBtn').addEventListener('click', async () => {
        if (!collectMode && !(await requestAdmin())) return;
        collectMode = !collectMode;
        if (!collectMode) root.querySelector('#unpaidOnly').checked = false;
        render();
    });
    root.querySelector('#unpaidOnly').addEventListener('change', render);

    root.querySelector('#rsvpListForm').addEventListener('change', async (e) => {
        if (!e.target.classList.contains('paid-checkbox')) return;
        const rsvpId = e.target.getAttribute('data-id');
        try {
            await updateDoc(doc(rsvpsRef, rsvpId), { paid: e.target.checked });
        } catch (err) {
            console.error(err);
            await showModal('alert', 'エラー', '集金の記録を保存できませんでした。<br>通信状況を確認して、もう一度お試しください。');
            render();
        }
    });

    // ------------------------------------------
    // 絞り込み
    // ------------------------------------------
    root.querySelectorAll('.gender-filter, .cat-filter').forEach((cb) => cb.addEventListener('change', render));
    root.querySelector('#searchName').addEventListener('input', render);

    // ------------------------------------------
    // データの受信
    // 誰かが更新するたびに届くが、入力途中の欄があるときは描き直しを後回しにする
    // （描き直すと入力中の文字が消えてしまうため）
    // ------------------------------------------
    function requestRender() {
        const active = document.activeElement;
        const isEditing = active && listContainer.contains(active)
            && ((active.tagName === 'INPUT' && active.type !== 'checkbox') || active.tagName === 'SELECT');
        if (isEditing || isDragging) {
            pendingRender = true;
            return;
        }
        render();
    }

    listContainer.addEventListener('focusout', () => {
        setTimeout(() => {
            if (pendingRender && !listContainer.contains(document.activeElement)) {
                pendingRender = false;
                render();
            }
        }, 0);
    });

    const live = liveList(eventId, 'rsvps', (list) => {
        rsvpDataList = list;
        loaded = true;
        requestRender();
        if (onData) onData(rsvpDataList);
    }, () => {
        if (loaded) return; // 控えを表示できていれば、そのままにする
        listContainer.innerHTML = `<div class="text-center text-rose-500 text-xs py-6">名簿の読み込みに失敗しました。ページを再読み込みしてください。</div>`;
    });

    // ------------------------------------------
    // 描画
    // ------------------------------------------
    function render() {
        pendingRender = false;
        const adminMode = getAdminMode();
        const editable = canAnswer();

        // 回答ボタン／締切表示／あなたの回答
        toggleRegBtn.classList.toggle('hidden', !editable);
        root.querySelector('#closedNotice').classList.toggle('hidden', editable);
        if (!editable && !regForm.classList.contains('hidden')) closeRegForm();
        updateRegButton();
        renderMyAnswers(editable);

        root.querySelector('#editNotice').innerHTML = collectMode
            ? "【集金チェック中】「集金」欄のチェックを付け外しすると、すぐに保存されます。"
            : adminMode
            ? "【管理者モード】名前・性別・カテゴリーの編集や、左端のアイコンをドラッグして並び替えができます。（※絞り込み中は並び替えできません）"
            : editable
                ? "名前を押すと、その人の回答を変更できます。"
                : "回答は締め切られました。変更が必要な場合は幹事に連絡してください。";

        const activeGenders = Array.from(root.querySelectorAll('.gender-filter')).filter((cb) => cb.checked).map((cb) => cb.value);

        // カテゴリー未設定の人がいるときだけ「未設定」の絞り込みを表示
        const hasUncategorized = hasCategories && rsvpDataList.some((d) => effectiveCategory(d) === UNCATEGORIZED);
        const uncatLabel = root.querySelector('#uncatFilterLabel');
        if (uncatLabel) uncatLabel.classList.toggle('hidden', !hasUncategorized);
        const visibleCatFilters = Array.from(root.querySelectorAll('.cat-filter'))
            .filter((cb) => cb.value !== UNCATEGORIZED || hasUncategorized);
        const activeCats = visibleCatFilters.filter((cb) => cb.checked).map((cb) => cb.value);

        const searchStr = root.querySelector('#searchName').value.trim().toLowerCase();

        // 集金：参加費が設定されているか、すでに集金済みの人がいるときに表示
        const showCollect = feeAmount > 0 || rsvpDataList.some((d) => d.paid);
        const canCheckPaid = collectMode || adminMode;
        const unpaidOnly = collectMode && root.querySelector('#unpaidOnly').checked;

        const isFiltered = activeGenders.length < 3 || searchStr !== '' || activeCats.length < visibleCatFilters.length || unpaidOnly;
        const canSort = adminMode && !isFiltered;

        // カテゴリ順 ＞ 任意の並び順(order) ＞ 性別順（男→女→他）
        const genderOrder = { '男': 1, '女': 2, 'その他': 3 };
        const catIndex = (d) => {
            const i = categories.indexOf(effectiveCategory(d));
            return i === -1 ? 999 : i;
        };
        rsvpDataList.sort((a, b) => {
            const ca = catIndex(a), cb = catIndex(b);
            if (ca !== cb) return ca - cb;
            const oa = typeof a.order === 'number' ? a.order : 999999;
            const ob = typeof b.order === 'number' ? b.order : 999999;
            if (oa !== ob) return oa - ob;
            return genderOrder[normalizeGender(a.gender)] - genderOrder[normalizeGender(b.gender)];
        });

        const counts = { '-': 0, '〇': 0, '△': 0, '×': 0 };
        let visibleTotal = 0;
        let currentCategoryRendered = null;

        // 列幅を固定
        const dragWidth = "w-[28px] md:w-[36px]";
        const catWidth = "w-[64px] md:w-[80px]";
        const nameWidth = hasCategories ? "w-[120px] md:w-[160px]" : "w-[150px] md:w-[220px]";
        const statusWidth = "w-[44px] md:w-[56px]";
        // 集金チェック中はコメント列を隠し、集金列を一番右に広く取る（チェックを押しやすく）
        const paidWidth = collectMode ? "flex-1 min-w-0" : "w-[36px] md:w-[48px] border-r border-stone-200";
        const commentWidth = "flex-1 min-w-0";

        const headerHtml = `
            <div class="flex items-stretch w-full bg-[#F4F1EA] border-b border-stone-300 text-xs font-bold text-stone-500 text-center">
                ${canSort ? `<div class="${dragWidth} border-r border-stone-200 py-1.5 shrink-0"></div>` : ''}
                ${hasCategories ? `<div class="${catWidth} border-r border-stone-200 py-1.5 flex justify-center items-center">カテゴリ</div>` : ''}
                <div class="${nameWidth} border-r border-stone-200 py-1.5 flex justify-center items-center">お名前</div>
                <div class="${statusWidth} border-r border-stone-200 py-1.5 flex justify-center items-center">出欠</div>
                ${showCollect ? `<div class="${paidWidth} py-1.5 flex justify-center items-center">集金</div>` : ''}
                ${collectMode ? '' : `<div class="${commentWidth} py-1.5 flex justify-center items-center">コメント</div>`}
            </div>
        `;

        const bodyDiv = document.createElement('div');
        bodyDiv.className = "flex flex-col w-full";

        rsvpDataList.forEach((data) => {
            const gender = normalizeGender(data.gender);
            if (!activeGenders.includes(gender)) return;

            const cat = effectiveCategory(data);
            if (hasCategories && !activeCats.includes(cat)) return;

            const fullNameForSearch = `${data.lastName || ''} ${data.firstName || ''}`.trim().toLowerCase();
            if (searchStr && !fullNameForSearch.includes(searchStr)) return;

            const status = normalizeStatus(data.status);
            if (unpaidOnly && (status !== '〇' || data.paid)) return;

            visibleTotal++;
            counts[status]++;

            let isFirstOfCategory = false;
            if (hasCategories && cat !== currentCategoryRendered) {
                isFirstOfCategory = true;
                currentCategoryRendered = cat;
            }

            const row = document.createElement('div');
            row.setAttribute('data-id', data.id);
            row.setAttribute('data-category', cat);
            const isMine = mine.has(data.id);
            const tapToEdit = editable && !adminMode && !collectMode;
            row.className = `rsvp-row flex items-stretch w-full min-h-[44px] ${isMine ? 'bg-[#FBF3F0]' : 'bg-white'} ${tapToEdit ? 'cursor-pointer hover:bg-stone-50' : ''} transition flex-nowrap`;
            if (tapToEdit) {
                row.setAttribute('role', 'button');
                row.setAttribute('tabindex', '0');
                row.setAttribute('aria-label', `${fullName(data)} さんの回答を変更`);
                row.addEventListener('click', () => editRow(data.id));
                row.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') editRow(data.id); });
            }

            // カテゴリの区切り目は太線にする
            const catBorderTop = (isFirstOfCategory && visibleTotal > 1) ? 'border-t-[3px] border-stone-300' : 'border-t-0';
            let cellBorderTop = '';
            if (visibleTotal > 1) {
                cellBorderTop = (hasCategories && isFirstOfCategory) ? 'border-t-[3px] border-stone-300' : 'border-t border-stone-200';
            }

            // --- ドラッグハンドル列（管理者モード＆絞り込みなし時のみ） ---
            const dragCellHtml = canSort ? `
                <div class="${dragWidth} ${cellBorderTop} border-r border-stone-200 shrink-0 flex justify-center items-center rsvp-drag-handle cursor-grab active:cursor-grabbing touch-none">${svgDrag}</div>
            ` : '';

            // --- カテゴリ列 ---
            let catCellHtml = '';
            if (hasCategories) {
                if (adminMode) {
                    const opts = (cat === UNCATEGORIZED ? `<option value="" selected>未設定</option>` : '')
                        + categories.map((c) => `<option value="${escapeHTML(c)}" ${cat === c ? 'selected' : ''}>${escapeHTML(c)}</option>`).join('');
                    catCellHtml = `
                        <div class="${catWidth} ${catBorderTop} border-r border-stone-200 shrink-0 min-w-0 flex items-center">
                            <select name="${randomName()}" class="cat-dropdown w-full bg-transparent border-b border-transparent hover:border-stone-300 focus:outline-none text-xs text-stone-600 truncate cursor-pointer px-0.5" data-id="${data.id}">${opts}</select>
                        </div>
                    `;
                } else {
                    const label = cat === UNCATEGORIZED ? '<span class="text-stone-300">未設定</span>' : escapeHTML(cat);
                    catCellHtml = `
                        <div class="${catWidth} ${catBorderTop} border-r border-stone-200 shrink-0 px-1 overflow-x-auto hide-scrollbar flex items-center">
                            <div class="text-xs text-stone-500 font-bold whitespace-nowrap">${isFirstOfCategory ? label : ''}</div>
                        </div>
                    `;
                }
            }

            // --- 名前列 ---
            let nameHtml;
            if (adminMode) {
                nameHtml = `
                    <div class="${nameWidth} ${cellBorderTop} border-r border-stone-200 shrink-0 px-1 min-w-0 flex justify-between items-center gap-0.5 md:gap-1">
                        <input type="text" name="${randomName()}" maxlength="100" class="last-name-input w-[35%] min-w-0 bg-transparent border-b border-transparent hover:border-stone-300 focus:outline-none text-stone-800 font-bold truncate text-xs md:text-sm px-0.5" data-id="${data.id}" value="${escapeHTML(data.lastName || '')}" placeholder="姓">
                        <input type="text" name="${randomName()}" maxlength="100" class="first-name-input w-[35%] min-w-0 bg-transparent border-b border-transparent hover:border-stone-300 focus:outline-none text-stone-800 font-bold truncate text-xs md:text-sm px-0.5" data-id="${data.id}" value="${escapeHTML(data.firstName || '')}" placeholder="名">
                        <select name="${randomName()}" class="gender-dropdown w-[30%] min-w-0 shrink-0 bg-transparent border-b border-transparent hover:border-stone-300 focus:outline-none text-xs text-stone-500 cursor-pointer px-0.5 ml-auto" data-id="${data.id}">
                            <option value="男" ${gender === '男' ? 'selected' : ''}>(男)</option>
                            <option value="女" ${gender === '女' ? 'selected' : ''}>(女)</option>
                            <option value="その他" ${gender === 'その他' ? 'selected' : ''}>(他)</option>
                        </select>
                    </div>
                `;
            } else {
                nameHtml = `
                    <div class="${nameWidth} ${cellBorderTop} border-r border-stone-200 shrink-0 px-1.5 min-w-0 flex justify-between items-center gap-1">
                        <span class="min-w-0 flex items-center gap-1">
                            ${isMine ? '<span class="shrink-0 text-xs font-bold text-white bg-[#7B2C3A] px-1 rounded-md">あなた</span>' : ''}
                            <span class="font-bold text-stone-800 truncate text-xs md:text-sm">${escapeHTML(fullName(data))}</span>
                        </span>
                        ${data.gender ? `<span class="text-xs text-stone-500 shrink-0">(${escapeHTML(gender)})</span>` : ''}
                    </div>
                `;
            }

            // --- 出欠列（管理者モードは選択欄、それ以外は記号の表示） ---
            const statusIcon = { '〇': svgMaru, '△': svgSankaku, '×': svgBatsu, '-': svgDash }[status];
            const statusHtml = !adminMode ? `
                <div class="${statusWidth} ${cellBorderTop} border-r border-stone-200 shrink-0 flex justify-center items-center" aria-label="${{ '〇': '参加', '△': '未定', '×': '欠席', '-': '未回答' }[status]}">${bigIcon(statusIcon).replace('w-6 h-6', 'w-5 h-5')}</div>
            ` : `
                <div class="${statusWidth} ${cellBorderTop} border-r border-stone-200 shrink-0 px-1 flex justify-center items-center min-w-0">
                    <select name="${randomName()}" class="status-dropdown appearance-none w-full bg-transparent hover:bg-stone-100 focus:outline-none text-[13px] md:text-sm font-bold text-stone-800 cursor-pointer center-select transition disabled:cursor-default disabled:hover:bg-transparent disabled:opacity-100" data-id="${data.id}">
                        <option value="-" ${status === '-' ? 'selected' : ''}>-</option>
                        <option value="〇" ${status === '〇' ? 'selected' : ''}>〇</option>
                        <option value="△" ${status === '△' ? 'selected' : ''}>△</option>
                        <option value="×" ${status === '×' ? 'selected' : ''}>×</option>
                    </select>
                </div>
            `;

            // --- 集金列 ---
            let paidHtml = '';
            if (showCollect) {
                let inner = '';
                if (canCheckPaid) {
                    // 集金チェック中は、マス全体を押してもチェックできるようにする
                    inner = `<label onclick="event.stopPropagation()" class="${collectMode ? 'w-full self-stretch py-1.5' : ''} flex justify-center items-center gap-2 cursor-pointer select-none">
                        <input type="checkbox" name="${randomName()}" class="paid-checkbox w-5 h-5 accent-emerald-700 cursor-pointer" data-id="${data.id}" ${data.paid ? 'checked' : ''} aria-label="集金済み">
                        ${collectMode ? `<span class="text-[13px] md:text-sm font-bold ${data.paid ? 'text-emerald-700' : 'text-stone-500'}">${data.paid ? '集金済み' : '未集金'}</span>` : ''}
                    </label>`;
                } else if (data.paid) {
                    inner = `<span class="text-xs font-bold text-white bg-emerald-700 px-1 md:px-1.5 py-0.5 rounded-md">済</span>`;
                } else if (status === '〇') {
                    inner = `<span class="text-xs text-stone-500">未</span>`;
                }
                paidHtml = `<div class="${paidWidth} ${cellBorderTop} shrink-0 flex justify-center items-center">${inner}</div>`;
            }

            // --- コメント列（管理者モードは入力欄、それ以外は文字の表示） ---
            const commentLen = (data.comment || '').length;
            const commentText = `
                <div class="${commentWidth} ${cellBorderTop} px-2 py-1.5 flex items-center min-w-0">
                    <span class="text-stone-700 text-xs md:text-sm leading-snug break-words line-clamp-2" title="${escapeHTML(data.comment || '')}">${escapeHTML(data.comment || '')}</span>
                </div>`;
            const minW = commentLen > 8 ? `min-width: ${commentLen * 1.2}em;` : 'min-width: 100%;';
            const commentHtml = `
                <div class="${commentWidth} ${cellBorderTop} px-1 overflow-x-auto hide-scrollbar flex items-center">
                    <div class="w-max min-w-full">
                        <input type="text" name="${randomName()}" maxlength="1000" class="comment-input w-full bg-transparent border-b border-transparent hover:border-stone-300 focus:border-[#7B2C3A] focus:bg-white focus:outline-none text-stone-600 text-[13px] md:text-sm py-1.5 px-1 transition disabled:hover:border-transparent" style="${minW}" data-id="${data.id}" value="${escapeHTML(data.comment || '')}" placeholder="コメント">
                    </div>
                </div>
            `;

            row.innerHTML = dragCellHtml + catCellHtml + nameHtml + statusHtml + paidHtml + (collectMode ? '' : (adminMode ? commentHtml : commentText));
            bodyDiv.appendChild(row);
        });

        if (!loaded) {
            bodyDiv.innerHTML = SKELETON;
        } else if (visibleTotal === 0) {
            bodyDiv.innerHTML = `<div class="text-center text-stone-500 text-xs py-6">${rsvpDataList.length === 0 ? 'まだ登録がありません' : '該当する人がいません'}</div>`;
        }

        listContainer.innerHTML = loaded ? headerHtml : '';
        listContainer.appendChild(bodyDiv);

        if (listSortable) {
            listSortable.destroy();
            listSortable = null;
        }
        if (canSort && visibleTotal > 0) {
            listSortable = new Sortable(bodyDiv, {
                animation: 150,
                handle: '.rsvp-drag-handle',
                ghostClass: 'opacity-50',
                onStart: () => { isDragging = true; },
                onEnd: (evt) => {
                    isDragging = false;
                    if (evt.oldIndex === evt.newIndex) {
                        if (pendingRender) render();
                        return;
                    }
                    saveOrder(bodyDiv, evt);
                },
            });
        }

        // 集計は絞り込みに関係なく全員分
        const all = { '-': 0, '〇': 0, '△': 0, '×': 0 };
        rsvpDataList.forEach((d) => { all[normalizeStatus(d.status)]++; });
        const num = (n) => (loaded ? n : '–');
        const stat = (label, n, color, bg) => `
            <div class="rounded-lg ${bg} px-2 py-2 text-center">
                <div class="text-xs font-bold ${color}">${label}</div>
                <div class="text-2xl font-bold leading-tight ${color} tabular-nums">${num(n)}<span class="text-xs ml-0.5">人</span></div>
            </div>`;
        summaryArea.innerHTML = stat('参加', all['〇'], 'text-emerald-800', 'bg-[#EAF5EE]')
            + stat('未定', all['△'], 'text-amber-800', 'bg-[#FBF1DE]')
            + stat('欠席', all['×'], 'text-rose-800', 'bg-[#FBEAEC]');
        root.querySelector('#rosterTotal').textContent = !loaded ? '' : `${rsvpDataList.length}人${all['-'] ? `（未回答 ${all['-']}人）` : ''}`;

        // 絞り込み：10人以上になったら開ける場所を出す。絞り込み中は表示人数を出す
        const filterBox = root.querySelector('#filterBox');
        filterBox.classList.toggle('hidden', rsvpDataList.length < 10 && !isFiltered);
        root.querySelector('#filterState').textContent = isFiltered ? `（${visibleTotal}人を表示中）` : '';

        renderCollectArea(showCollect);
    }

    // 集金の集計（絞り込みに関係なく全員分）
    function renderCollectArea(showCollect) {
        const area = root.querySelector('#collectArea');
        area.classList.toggle('hidden', !showCollect);
        if (!showCollect) return;

        const attending = rsvpDataList.filter((d) => normalizeStatus(d.status) === '〇');
        const paidCount = rsvpDataList.filter((d) => d.paid).length;
        const unpaidAttending = attending.filter((d) => !d.paid).length;
        const yen = (n) => `${n.toLocaleString()}円`;

        root.querySelector('#collectSummary').innerHTML = `
            <span class="text-emerald-700 whitespace-nowrap">集金済み ${paidCount}人${feeAmount ? `（${yen(paidCount * feeAmount)}）` : ''}</span>
            <span class="text-stone-300 mx-1">/</span>
            <span class="whitespace-nowrap">参加 ${attending.length}人${feeAmount ? `（${yen(attending.length * feeAmount)}）` : ''}</span>
            ${unpaidAttending > 0
                ? `<span class="ml-1 text-rose-600 whitespace-nowrap">未集金 ${unpaidAttending}人</span>`
                : (attending.length > 0 ? '<span class="ml-1 text-emerald-700 whitespace-nowrap">全員集金済み</span>' : '')}
        `;

        const btn = root.querySelector('#collectBtn');
        btn.textContent = collectMode ? 'チェックを終える' : '集金チェック（幹事用）';
        btn.classList.toggle('bg-[#7B2C3A]', collectMode);
        btn.classList.toggle('text-white', collectMode);
        root.querySelector('#unpaidOnlyLabel').classList.toggle('hidden', !collectMode);
    }

    // 並び替えた順番を一括で保存（別カテゴリーの位置に移したらカテゴリーも変更）
    async function saveOrder(bodyDiv, evt) {
        const rows = Array.from(bodyDiv.querySelectorAll('.rsvp-row'));
        const movedRow = evt.item;
        const movedId = movedRow.getAttribute('data-id');

        let newCategoryForMoved = null;
        if (hasCategories) {
            const prevRow = rows[evt.newIndex - 1];
            const nextRow = rows[evt.newIndex + 1];
            const targetCat = prevRow
                ? prevRow.getAttribute('data-category')
                : (nextRow ? nextRow.getAttribute('data-category') : UNCATEGORIZED);
            if (targetCat !== movedRow.getAttribute('data-category')) newCategoryForMoved = targetCat;
        }

        try {
            // 一括書き込みは500件までなので分割する
            for (let i = 0; i < rows.length; i += 400) {
                const batch = writeBatch(db);
                rows.slice(i, i + 400).forEach((r, j) => {
                    const docId = r.getAttribute('data-id');
                    const updateData = { order: i + j };
                    if (docId === movedId && newCategoryForMoved !== null) updateData.category = newCategoryForMoved;
                    batch.update(doc(rsvpsRef, docId), updateData);
                });
                await batch.commit();
            }
        } catch (err) {
            console.error("並び順の保存に失敗しました:", err);
            await showModal('alert', 'エラー', '並び順の保存に失敗しました。');
            render();
        }
    }

    return { render };
}
