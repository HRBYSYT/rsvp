// 名簿（新規登録フォーム・絞り込み・一覧・並び替え）
import {
    collection, doc, addDoc, updateDoc, onSnapshot, writeBatch, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import Sortable from 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.1/modular/sortable.esm.js';
import { db } from './firebase.js';
import { escapeHTML, randomName, normalizeStatus, normalizeGender, parseFeeAmount } from './utils.js';
import { showModal, svgSearch, svgDrag, svgMaru, svgSankaku, svgBatsu, svgDash } from './ui.js';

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
    let listSortable = null;
    let pendingRender = false;
    let isDragging = false;

    root.innerHTML = `
        <div id="regArea" class="mb-5 text-center">
            <button id="toggleRegBtn" type="button" class="bg-[#7B2C3A] text-white text-sm font-bold px-8 py-3 rounded-sm shadow-md hover:bg-[#5A1F29] transition tracking-widest">＋ 新規名簿登録</button>
            <p id="closedNotice" class="hidden text-sm font-bold text-stone-500 bg-stone-100 border border-stone-200 rounded-sm py-3">回答は締め切られました</p>
        </div>

        <form id="registrationForm" autocomplete="off" onsubmit="return false;" class="mb-8 bg-[#F4F1EA] p-4 border border-stone-200 rounded-sm hidden">
            <div class="space-y-3 text-sm max-w-xl mx-auto">
                <div class="grid grid-cols-2 gap-3">
                    <input type="text" id="regLastName" name="${randomName()}" autocomplete="new-password" maxlength="100" class="w-full border border-stone-300 p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white" placeholder="姓">
                    <input type="text" id="regFirstName" name="${randomName()}" autocomplete="new-password" maxlength="100" class="w-full border border-stone-300 p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white" placeholder="名">
                </div>

                <div class="bg-white p-2 border border-stone-200 flex justify-center gap-4">
                    <label class="flex items-center gap-1 cursor-pointer text-stone-700 font-bold"><input type="radio" name="regGender" value="男" checked class="accent-[#7B2C3A]"> 男</label>
                    <label class="flex items-center gap-1 cursor-pointer text-stone-700 font-bold"><input type="radio" name="regGender" value="女" class="accent-[#7B2C3A]"> 女</label>
                    <label class="flex items-center gap-1 cursor-pointer text-stone-700 font-bold"><input type="radio" name="regGender" value="その他" class="accent-[#7B2C3A]"> その他</label>
                </div>

                ${hasCategories ? `
                <div class="mt-3 pt-3 border-t border-stone-200">
                    <label class="block text-xs font-bold text-stone-500 mb-1">カテゴリーを選択</label>
                    <select id="regCategory" class="w-full border border-stone-300 p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white rounded-sm">
                        ${categories.map((c, i) => `<option value="${escapeHTML(c)}" ${i === 0 ? 'selected' : ''}>${escapeHTML(c)}</option>`).join('')}
                    </select>
                </div>
                ` : ''}

                <div class="bg-white p-2 border border-stone-200 flex justify-center gap-3 text-sm">
                    <label class="flex items-center gap-1 cursor-pointer text-stone-700 font-bold"><input type="radio" name="regStatus" value="-" checked class="accent-[#7B2C3A]"> ${svgDash}</label>
                    <label class="flex items-center gap-1 cursor-pointer text-stone-700 font-bold"><input type="radio" name="regStatus" value="〇" class="accent-[#7B2C3A]"> ${svgMaru}</label>
                    <label class="flex items-center gap-1 cursor-pointer text-stone-700 font-bold"><input type="radio" name="regStatus" value="△" class="accent-[#7B2C3A]"> ${svgSankaku}</label>
                    <label class="flex items-center gap-1 cursor-pointer text-stone-700 font-bold"><input type="radio" name="regStatus" value="×" class="accent-[#7B2C3A]"> ${svgBatsu}</label>
                </div>

                <input type="text" id="regGuestComment" name="${randomName()}" autocomplete="new-password" maxlength="1000" class="w-full border border-stone-300 p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white" placeholder="コメント・備考">
                <button id="submitBtn" type="button" class="w-full bg-[#7B2C3A] text-white font-bold py-2.5 rounded-sm hover:bg-[#5A1F29] transition shadow-sm disabled:opacity-60">リストに追加する</button>
            </div>
        </form>

        <div class="mb-3 border-b-2 border-stone-300 pb-2">
            <div class="flex flex-col md:flex-row md:items-end justify-between gap-3">
                <h2 class="text-base md:text-lg font-bold text-stone-800 tracking-wider pl-1">名簿</h2>
                <div id="summaryArea" class="text-xs md:text-sm font-bold text-stone-600 flex flex-wrap gap-3 pl-1"></div>
            </div>

            <div class="mt-3 pt-2 border-t border-stone-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div class="flex flex-col gap-1 pl-1">
                    <div class="flex items-center gap-3 text-xs md:text-sm text-stone-600 font-bold">
                        <span class="text-[10px] md:text-xs text-stone-400 font-normal">表示:</span>
                        <label class="flex items-center gap-1 cursor-pointer"><input type="checkbox" class="gender-filter accent-[#7B2C3A]" value="男" checked> 男</label>
                        <label class="flex items-center gap-1 cursor-pointer"><input type="checkbox" class="gender-filter accent-[#7B2C3A]" value="女" checked> 女</label>
                        <label class="flex items-center gap-1 cursor-pointer"><input type="checkbox" class="gender-filter accent-[#7B2C3A]" value="その他" checked> その他</label>
                    </div>
                    ${hasCategories ? `
                    <div class="flex items-center flex-wrap gap-3 mt-1 font-bold text-xs md:text-sm text-stone-600">
                        <span class="text-[10px] md:text-xs text-stone-400 font-normal">枠:</span>
                        ${categories.map((c) => `
                            <label class="flex items-center gap-1 cursor-pointer"><input type="checkbox" class="cat-filter accent-[#7B2C3A]" value="${escapeHTML(c)}" checked> ${escapeHTML(c)}</label>
                        `).join('')}
                        <label id="uncatFilterLabel" class="hidden flex items-center gap-1 cursor-pointer text-stone-400"><input type="checkbox" class="cat-filter accent-[#7B2C3A]" value="${UNCATEGORIZED}" checked> 未設定</label>
                    </div>
                    ` : ''}
                </div>

                <div class="w-full md:w-56 relative mt-1 md:mt-0">
                    <input type="text" id="searchName" name="${randomName()}" autocomplete="off" class="w-full border border-stone-300 rounded-sm p-1.5 md:p-2 text-base md:text-sm focus:outline-none focus:border-[#7B2C3A] bg-white transition pr-8" placeholder="名前で検索">
                    <div class="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-stone-400">${svgSearch}</div>
                </div>
            </div>
        </div>

        <div id="collectArea" class="hidden mb-3 p-2.5 bg-white border border-stone-200 rounded-sm text-xs md:text-sm">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div id="collectSummary" class="font-bold text-stone-600"></div>
                <button id="collectBtn" type="button" class="px-3 py-1.5 text-xs font-bold rounded-sm border border-[#7B2C3A] text-[#7B2C3A] hover:bg-[#7B2C3A] hover:text-white transition whitespace-nowrap">集金チェック（幹事用）</button>
            </div>
            <label id="unpaidOnlyLabel" class="hidden mt-2 flex items-center gap-1.5 cursor-pointer text-stone-600 font-bold select-none w-fit">
                <input type="checkbox" id="unpaidOnly" class="accent-[#7B2C3A]"> 参加（〇）で未集金の人だけ表示
            </label>
        </div>

        <p id="editNotice" class="text-[10px] text-stone-400 mb-1 pl-1 leading-snug"></p>

        <form id="rsvpListForm" autocomplete="off" onsubmit="return false;" class="bg-white rounded-sm shadow-sm border border-stone-200 overflow-hidden">
            <div id="rsvpListContainer" class="w-full"><div class="text-center text-stone-400 text-xs py-6">読み込み中...</div></div>
        </form>
    `;

    const listContainer = root.querySelector('#rsvpListContainer');
    const summaryArea = root.querySelector('#summaryArea');
    const regForm = root.querySelector('#registrationForm');
    const toggleRegBtn = root.querySelector('#toggleRegBtn');
    const submitBtn = root.querySelector('#submitBtn');

    const canAnswer = () => getAdminMode() || !isClosed();
    const effectiveCategory = (data) => (hasCategories && categories.includes(data.category) ? data.category : UNCATEGORIZED);

    // ------------------------------------------
    // 新規登録
    // ------------------------------------------
    function closeRegForm() {
        regForm.classList.add('hidden');
        toggleRegBtn.textContent = "＋ 新規名簿登録";
    }

    toggleRegBtn.addEventListener('click', () => {
        const willOpen = regForm.classList.contains('hidden');
        regForm.classList.toggle('hidden', !willOpen);
        toggleRegBtn.textContent = willOpen ? "－ 閉じる" : "＋ 新規名簿登録";
    });

    submitBtn.addEventListener('click', async () => {
        const lastName = root.querySelector('#regLastName').value.trim();
        const firstName = root.querySelector('#regFirstName').value.trim();
        if (!lastName && !firstName) return showModal('alert', '入力エラー', '姓名のどちらかは入力してください。');

        const catEl = root.querySelector('#regCategory');
        const maxOrder = rsvpDataList.reduce((m, r) => (typeof r.order === 'number' && r.order > m ? r.order : m), -1);

        submitBtn.textContent = "追加中...";
        submitBtn.disabled = true;
        try {
            await addDoc(rsvpsRef, {
                lastName,
                firstName,
                gender: root.querySelector('input[name="regGender"]:checked')?.value || 'その他',
                category: catEl ? catEl.value : '',
                status: root.querySelector('input[name="regStatus"]:checked').value,
                comment: root.querySelector('#regGuestComment').value.trim(),
                order: maxOrder + 1,
                createdAt: serverTimestamp(),
            });
            regForm.reset();
            closeRegForm();
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', writeErrorMessage(e, isClosed()));
        } finally {
            submitBtn.textContent = "リストに追加する";
            submitBtn.disabled = false;
        }
    });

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

    onSnapshot(rsvpsRef, (snapshot) => {
        rsvpDataList = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        requestRender();
        if (onData) onData(rsvpDataList);
    }, (err) => {
        console.error(err);
        listContainer.innerHTML = `<div class="text-center text-rose-500 text-xs py-6">名簿の読み込みに失敗しました。ページを再読み込みしてください。</div>`;
    });

    // ------------------------------------------
    // 描画
    // ------------------------------------------
    function render() {
        pendingRender = false;
        const adminMode = getAdminMode();
        const editable = canAnswer();

        // 登録ボタン／締切表示
        toggleRegBtn.classList.toggle('hidden', !editable);
        root.querySelector('#closedNotice').classList.toggle('hidden', editable);
        if (!editable) closeRegForm();

        root.querySelector('#editNotice').innerHTML = collectMode
            ? "【集金チェック中】「集金」欄のチェックを付け外しすると、すぐに保存されます。"
            : adminMode
            ? "【管理者モード】名前・性別・カテゴリーの編集や、左端のアイコンをドラッグして並び替えができます。（※絞り込み中は並び替えできません）"
            : editable
                ? "※自分の行の「出欠」や「コメント」はクリックして編集できます。<br>枠からはみ出る部分は横にスクロールして読めます。"
                : "※回答は締め切られました。変更が必要な場合は幹事に連絡してください。";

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
            <div class="flex items-stretch w-full bg-[#F4F1EA] border-b border-stone-300 text-[10px] md:text-xs font-bold text-stone-500 text-center">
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
            row.className = "rsvp-row flex items-stretch w-full bg-white hover:bg-stone-50 transition flex-nowrap";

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
                            <select name="${randomName()}" class="cat-dropdown w-full bg-transparent border-b border-transparent hover:border-stone-300 focus:outline-none text-[9px] md:text-xs text-stone-600 truncate cursor-pointer px-0.5" data-id="${data.id}">${opts}</select>
                        </div>
                    `;
                } else {
                    const label = cat === UNCATEGORIZED ? '<span class="text-stone-300">未設定</span>' : escapeHTML(cat);
                    catCellHtml = `
                        <div class="${catWidth} ${catBorderTop} border-r border-stone-200 shrink-0 px-1 overflow-x-auto hide-scrollbar flex items-center">
                            <div class="text-[10px] md:text-xs text-stone-500 font-bold whitespace-nowrap">${isFirstOfCategory ? label : ''}</div>
                        </div>
                    `;
                }
            }

            // --- 名前列 ---
            let nameHtml;
            if (adminMode) {
                nameHtml = `
                    <div class="${nameWidth} ${cellBorderTop} border-r border-stone-200 shrink-0 px-1 min-w-0 flex justify-between items-center gap-0.5 md:gap-1">
                        <input type="text" name="${randomName()}" maxlength="100" class="last-name-input w-[35%] min-w-0 bg-transparent border-b border-transparent hover:border-stone-300 focus:outline-none text-stone-800 font-bold truncate text-[10px] md:text-sm px-0.5" data-id="${data.id}" value="${escapeHTML(data.lastName || '')}" placeholder="姓">
                        <input type="text" name="${randomName()}" maxlength="100" class="first-name-input w-[35%] min-w-0 bg-transparent border-b border-transparent hover:border-stone-300 focus:outline-none text-stone-800 font-bold truncate text-[10px] md:text-sm px-0.5" data-id="${data.id}" value="${escapeHTML(data.firstName || '')}" placeholder="名">
                        <select name="${randomName()}" class="gender-dropdown w-[30%] min-w-0 shrink-0 bg-transparent border-b border-transparent hover:border-stone-300 focus:outline-none text-[9px] md:text-xs text-stone-400 cursor-pointer px-0.5 ml-auto" data-id="${data.id}">
                            <option value="男" ${gender === '男' ? 'selected' : ''}>(男)</option>
                            <option value="女" ${gender === '女' ? 'selected' : ''}>(女)</option>
                            <option value="その他" ${gender === 'その他' ? 'selected' : ''}>(他)</option>
                        </select>
                    </div>
                `;
            } else {
                const fullName = `${escapeHTML(data.lastName || '')} ${escapeHTML(data.firstName || '')}`.trim();
                nameHtml = `
                    <div class="${nameWidth} ${cellBorderTop} border-r border-stone-200 shrink-0 px-1 min-w-0 flex justify-between items-center gap-1">
                        <span class="font-bold text-stone-800 truncate text-[11px] md:text-sm">${fullName}</span>
                        ${data.gender ? `<span class="text-[9px] md:text-[10px] text-stone-400 shrink-0 ml-1">(${escapeHTML(gender)})</span>` : ''}
                    </div>
                `;
            }

            // --- 出欠列 ---
            const disabledAttr = editable ? '' : 'disabled';
            const statusHtml = `
                <div class="${statusWidth} ${cellBorderTop} border-r border-stone-200 shrink-0 px-1 flex justify-center items-center min-w-0">
                    <select name="${randomName()}" ${disabledAttr} class="status-dropdown appearance-none w-full bg-transparent hover:bg-stone-100 focus:outline-none text-[13px] md:text-sm font-bold text-stone-800 cursor-pointer center-select transition disabled:cursor-default disabled:hover:bg-transparent disabled:opacity-100" data-id="${data.id}">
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
                    inner = `<label class="${collectMode ? 'w-full self-stretch py-1.5' : ''} flex justify-center items-center gap-2 cursor-pointer select-none">
                        <input type="checkbox" name="${randomName()}" class="paid-checkbox w-5 h-5 accent-emerald-600 cursor-pointer" data-id="${data.id}" ${data.paid ? 'checked' : ''} aria-label="集金済み">
                        ${collectMode ? `<span class="text-[11px] md:text-sm font-bold ${data.paid ? 'text-emerald-700' : 'text-stone-400'}">${data.paid ? '集金済み' : '未集金'}</span>` : ''}
                    </label>`;
                } else if (data.paid) {
                    inner = `<span class="text-[10px] md:text-xs font-bold text-white bg-emerald-600 px-1 md:px-1.5 py-0.5 rounded-sm">済</span>`;
                } else if (status === '〇') {
                    inner = `<span class="text-[10px] md:text-xs text-stone-300">未</span>`;
                }
                paidHtml = `<div class="${paidWidth} ${cellBorderTop} shrink-0 flex justify-center items-center">${inner}</div>`;
            }

            // --- コメント列 ---
            const commentLen = (data.comment || '').length;
            const minW = commentLen > 8 ? `min-width: ${commentLen * 1.2}em;` : 'min-width: 100%;';
            const commentHtml = `
                <div class="${commentWidth} ${cellBorderTop} px-1 overflow-x-auto hide-scrollbar flex items-center">
                    <div class="w-max min-w-full">
                        <input type="text" name="${randomName()}" ${disabledAttr} maxlength="1000" class="comment-input w-full bg-transparent border-b border-transparent hover:border-stone-300 focus:border-[#7B2C3A] focus:bg-white focus:outline-none text-stone-600 text-[11px] md:text-sm py-1.5 px-1 transition disabled:hover:border-transparent" style="${minW}" data-id="${data.id}" value="${escapeHTML(data.comment || '')}" placeholder="${editable ? 'コメントを追加' : ''}">
                    </div>
                </div>
            `;

            row.innerHTML = dragCellHtml + catCellHtml + nameHtml + statusHtml + paidHtml + (collectMode ? '' : commentHtml);
            bodyDiv.appendChild(row);
        });

        if (visibleTotal === 0) {
            bodyDiv.innerHTML = `<div class="text-center text-stone-400 text-xs py-6">${rsvpDataList.length === 0 ? 'まだ登録がありません' : '該当する人がいません'}</div>`;
        }

        listContainer.innerHTML = headerHtml;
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

        summaryArea.innerHTML = `
            <span class="text-emerald-600">〇 参加 ${counts['〇']}人</span>
            <span class="text-amber-500">△ 未定 ${counts['△']}人</span>
            <span class="text-rose-600">× 欠席 ${counts['×']}人</span>
            <span class="text-stone-400 font-normal ml-2">（表示中 ${visibleTotal}人）</span>
        `;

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
