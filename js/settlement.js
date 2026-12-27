// 割り勘・精算の画面部品（割り勘ページ・出欠確認ページで共通）
//
//   events/{id}/expenses … 立て替えの記録 { title, amount, payerId, participantIds }
//   events/{id}/payments … 精算済みの支払い { from, to, amount }
//
// メンバーは呼び出し側から setMembers で渡す（割り勘ページ: 登録したメンバー / 出欠確認: 参加〇の人）
import {
    collection, doc, addDoc, updateDoc, deleteDoc, deleteField, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { db, ensureSignedIn } from './firebase.js';
import { liveList } from './live.js';
import { escapeHTML, randomName, formatFeeInput } from './utils.js';
import { showModal, SKELETON } from './ui.js';
import { splitShares, expenseShares, checkFixedShares, computeBalances, computeTransfers } from './settle.js';

export const MAX_AMOUNT = 10000000;
const yen = (n) => `${n.toLocaleString()}円`;
// 画面に大きく出す金額。数字を主役にして、「円」は小さく添える
const money = (n, size) => `<span class="font-bold tabular-nums whitespace-nowrap ${size}">${n.toLocaleString()}<span class="text-[0.65em] ml-0.5">円</span></span>`;
// 金額の隣に置く名前・内容。長いときはスマホでは1行のまま横にスライドできる（金額は動かない。見た目は src/input.css の .slide）
const slide = (html, text, cls = '') => `<span class="slide ${cls}" title="${escapeHTML(text)}">${html}</span>`;
const tsMillis = (x) => (x && typeof x.toMillis === 'function' ? x.toMillis() : Date.now());

const inputCls = "w-full border border-stone-300 rounded-md p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white transition";

// heading: 見出し / note: 見出しの下の説明 / emptyMembersMessage: メンバーがいないときの案内
// onExpensesChange(件数): 記録の件数が変わったとき（出欠確認ページで、記録があれば最初から開いておくため）
export function setupSettlement({ root, eventId, heading = '割り勘・精算', note = '', emptyMembersMessage = '', onExpensesChange = null }) {
    const expensesRef = collection(db, "events", eventId, "expenses");
    const paymentsRef = collection(db, "events", eventId, "payments");

    let members = [];          // 立て替え・負担の対象に選べる人 [{ id, name }]
    let nameMap = new Map();   // id → 名前（選べない人も含む）
    let expenses = null;       // 立て替え・精算済みの記録（届くまでは null）
    let payments = null;
    let editingId = null;      // 編集中の立て替え（新規なら null）
    let readFixed = () => ({}); // 入力中の「負担額の指定」を読み取る（フォームを開くたびに差し替え）

    root.innerHTML = `
        <div class="section-title">
            <h2>${escapeHTML(heading)}</h2>
        </div>
        <div data-s="total" class="hidden mb-4 flex items-end justify-between gap-3 bg-[#F4F1EA] rounded-md px-4 py-3"></div>
        ${note ? `<p data-s="note" class="text-sm text-stone-600 mb-3 pl-1 leading-relaxed">${note}</p>` : ''}
        <div class="mb-4 text-center">
            <button data-s="addBtn" type="button" class="block w-full md:w-auto md:min-w-[20rem] mx-auto bg-[#7B2C3A] text-white text-base font-bold px-8 py-3.5 rounded-md shadow-md hover:bg-[#5A1F29] transition tracking-widest">立て替えを記録する</button>
            <p data-s="noMembers" class="hidden text-xs text-stone-500 bg-stone-100 border border-stone-200 rounded-md py-3 px-2">${emptyMembersMessage}</p>
        </div>
        <form data-s="form" autocomplete="off" onsubmit="return false;" class="hidden mb-6 bg-[#F4F1EA] p-3 md:p-4 border border-stone-200 rounded-md"></form>

        <h3 class="font-bold text-[#2B2523] text-lg mb-2 pl-2 border-l-[3px] border-[#7B2C3A]">精算方法</h3>
        <div data-s="transfers" class="mb-8"></div>

        <div class="flex items-end justify-between gap-3 mb-2">
            <h3 class="font-bold text-[#2B2523] text-lg pl-2 border-l-[3px] border-[#7B2C3A]">立て替えの記録</h3>
            <span data-s="editHint" class="hidden text-xs font-medium text-stone-600">押すと修正できます</span>
        </div>
        <div data-s="expenses" class="mb-8"></div>

        <details data-s="balanceBox" class="hidden bg-white border border-stone-200 rounded-md">
            <summary class="cursor-pointer select-none px-4 py-3 text-base font-bold text-[#2B2523]">メンバーごとの内訳</summary>
            <div data-s="balances" class="border-t border-stone-200 divide-y divide-stone-200"></div>
        </details>
    `;

    const $ = (name) => root.querySelector(`[data-s="${name}"]`);
    const form = $('form');
    const addBtn = $('addBtn');
    const nameOf = (id) => nameMap.get(id) || '（名簿にいない人）';

    // ------------------------------------------
    // 立て替えの入力フォーム
    // ------------------------------------------
    function closeForm() {
        form.classList.add('hidden');
        form.innerHTML = '';
        editingId = null;
        addBtn.textContent = '立て替えを記録する';
    }

    function openForm(expense = null) {
        editingId = expense ? expense.id : null;
        // 選べる人 ＋ 編集中の記録に含まれる人
        const choices = [...members];
        if (expense) {
            [expense.payerId, ...(expense.participantIds || [])].forEach((id) => {
                if (!choices.some((m) => m.id === id)) choices.push({ id, name: nameOf(id) });
            });
        }
        const checked = new Set(expense ? expense.participantIds : choices.map((m) => m.id));
        const payerId = expense ? expense.payerId : '';
        // 負担額を指定した人の入力値（id → 数字の文字列）
        const fixedInput = new Map(Object.entries((expense && expense.fixedShares) || {}).map(([id, v]) => [id, String(v)]));
        const hasFixed = fixedInput.size > 0;

        form.innerHTML = `
            <div class="space-y-3 text-sm max-w-xl mx-auto">
                ${expense ? '<p class="text-xs font-bold text-[#7B2C3A]">立て替えの記録を修正</p>' : ''}
                <div>
                    <label class="block font-bold mb-1 text-stone-700">内容</label>
                    <input type="text" data-s="title" name="${randomName()}" autocomplete="off" maxlength="100" class="${inputCls}" placeholder="例：お店代、タクシー代、レンタカー" value="${escapeHTML(expense ? expense.title : '')}">
                </div>
                <div>
                    <label class="block font-bold mb-1 text-stone-700">金額 <span class="text-[#7B2C3A]">*</span></label>
                    <div class="flex items-center gap-2">
                        <input type="text" inputmode="numeric" pattern="[0-9]*" data-s="amount" name="${randomName()}" autocomplete="off" class="flex-1 min-w-0 md:max-w-xs border border-stone-300 rounded-md px-3 py-2 text-2xl font-bold tabular-nums focus:outline-none focus:border-[#7B2C3A] bg-white transition text-right" value="${expense ? escapeHTML(formatFeeInput(expense.amount)) : ''}">
                        <span class="text-stone-700 text-lg font-bold">円</span>
                    </div>
                </div>
                <div>
                    <label class="block font-bold mb-1 text-stone-700">立て替えた人 <span class="text-[#7B2C3A]">*</span></label>
                    <select data-s="payer" class="${inputCls}">
                        <option value="">選んでください</option>
                        ${choices.map((m) => `<option value="${escapeHTML(m.id)}" ${m.id === payerId ? 'selected' : ''}>${escapeHTML(m.name)}</option>`).join('')}
                    </select>
                </div>
                <div>
                    <div class="flex items-center justify-between mb-1">
                        <label class="font-bold text-stone-700">誰の分？ <span class="text-[#7B2C3A]">*</span></label>
                        <div class="flex gap-2 text-xs">
                            <button type="button" data-s="checkAll" class="text-[#7B2C3A] font-bold hover:underline">全員</button>
                            <button type="button" data-s="checkNone" class="text-stone-500 hover:underline">全員はずす</button>
                        </div>
                    </div>
                    <div class="flex flex-wrap gap-1.5 bg-white border border-stone-200 rounded-md p-2">
                        ${choices.map((m) => `
                            <label class="flex items-center gap-1.5 border border-stone-200 rounded-md px-3 py-2 text-base font-medium cursor-pointer select-none has-[:checked]:border-[#7B2C3A] has-[:checked]:bg-[#F4F1EA]">
                                <input type="checkbox" data-s="participant" value="${escapeHTML(m.id)}" class="accent-[#7B2C3A]" ${checked.has(m.id) ? 'checked' : ''}>
                                <span class="text-stone-700">${escapeHTML(m.name)}</span>
                            </label>`).join('')}
                    </div>
                    <p data-s="perPerson" class="text-sm font-medium text-stone-700 mt-2"></p>
                    <label class="mt-2 flex items-center gap-1.5 text-xs font-bold text-stone-600 cursor-pointer select-none w-fit">
                        <input type="checkbox" data-s="customToggle" class="accent-[#7B2C3A]" ${hasFixed ? 'checked' : ''}> 人によって負担額を変える
                    </label>
                    <div data-s="customArea" class="hidden mt-2 bg-white border border-stone-200 rounded-md p-2">
                        <p class="text-xs text-stone-500 mb-2 leading-snug">金額を入れた人はその額、空欄の人は残りを均等に割ります。</p>
                        <div data-s="customList" class="space-y-1.5"></div>
                        <p data-s="customSum" class="text-xs font-bold mt-2"></p>
                    </div>
                </div>
                <div class="flex gap-2">
                    <button data-s="submit" type="button" class="flex-1 bg-[#7B2C3A] text-white font-bold py-2.5 rounded-md hover:bg-[#5A1F29] transition shadow-sm disabled:opacity-60">${expense ? '修正を保存する' : '記録する'}</button>
                    <button data-s="cancel" type="button" class="bg-stone-300 px-4 py-2.5 rounded-md font-bold text-stone-700 hover:bg-stone-400 transition">キャンセル</button>
                </div>
                ${expense ? '<div class="text-right"><button data-s="delete" type="button" class="text-xs text-stone-500 hover:text-red-500 transition">この記録を削除する</button></div>' : ''}
            </div>`;

        form.classList.remove('hidden');
        addBtn.textContent = '－ 閉じる';

        const amountEl = $('amount');
        const getAmount = () => Number(amountEl.value.replace(/[^0-9]/g, '')) || 0;
        const checkedIds = () => [...form.querySelectorAll('[data-s="participant"]:checked')].map((c) => c.value);
        const customOn = () => $('customToggle').checked;

        // 金額指定の欄：数字の入った人だけを取り出す
        readFixed = () => {
            const fixed = {};
            if (!customOn()) return fixed;
            checkedIds().forEach((id) => {
                const v = (fixedInput.get(id) || '').replace(/[^0-9]/g, '');
                if (v !== '') fixed[id] = Number(v);
            });
            return fixed;
        };

        // 空欄の人に入る金額（自動）と、合計のチェックを表示
        const updateCustom = () => {
            const amount = getAmount();
            const ids = checkedIds();
            const fixed = readFixed();
            const shares = expenseShares({ amount, payerId: $('payer').value, participantIds: ids, fixedShares: fixed });
            form.querySelectorAll('[data-custom]').forEach((inp) => {
                const id = inp.getAttribute('data-custom');
                inp.placeholder = id in fixed ? '' : `自動 ${(shares.get(id) || 0).toLocaleString()}`;
            });
            const err = amount ? checkFixedShares(amount, ids, fixed) : null;
            const sumEl = $('customSum');
            if (!amount) { sumEl.textContent = '先に金額を入れてください。'; sumEl.className = 'text-xs font-bold mt-2 text-stone-500'; }
            else if (err) { sumEl.textContent = err; sumEl.className = 'text-xs font-bold mt-2 text-rose-600'; }
            else { sumEl.textContent = `✓ 合計 ${yen(amount)} になっています`; sumEl.className = 'text-xs font-bold mt-2 text-emerald-700'; }
        };

        const renderCustom = () => {
            $('customArea').classList.toggle('hidden', !customOn());
            if (!customOn()) return;
            const ids = new Set(checkedIds());
            $('customList').innerHTML = choices.filter((m) => ids.has(m.id)).map((m) => `
                <div class="flex items-center gap-2">
                    <span class="flex-1 min-w-0 truncate text-stone-700">${escapeHTML(m.name)}</span>
                    <input type="text" inputmode="numeric" pattern="[0-9]*" data-custom="${escapeHTML(m.id)}" name="${randomName()}" autocomplete="off" class="w-32 border border-stone-300 rounded-md p-1.5 text-base text-right focus:outline-none focus:border-[#7B2C3A] bg-white" value="${escapeHTML(formatFeeInput(fixedInput.get(m.id) || ''))}">
                    <span class="text-stone-600 text-xs">円</span>
                </div>`).join('') || '<p class="text-xs text-stone-500">「誰の分？」を選んでください。</p>';
            form.querySelectorAll('[data-custom]').forEach((inp) => {
                inp.addEventListener('input', () => {
                    inp.value = formatFeeInput(inp.value);
                    fixedInput.set(inp.getAttribute('data-custom'), inp.value);
                    updateCustom();
                });
            });
            updateCustom();
        };

        const updatePerPerson = () => {
            const amount = getAmount();
            const ids = checkedIds();
            const shares = [...splitShares(amount, ids, $('payer').value).values()];
            if (customOn() || !amount || ids.length === 0) { $('perPerson').textContent = ''; }
            else {
                const min = Math.min(...shares);
                const max = Math.max(...shares);
                $('perPerson').innerHTML = `${ids.length}人で割ると、1人 ${money(min, 'text-xl text-[#7B2C3A]')}${min === max ? '' : ` 〜 ${money(max, 'text-xl text-[#7B2C3A]')}`}`;
            }
            renderCustom();
        };
        amountEl.addEventListener('input', () => { amountEl.value = formatFeeInput(amountEl.value); updatePerPerson(); });
        form.querySelectorAll('[data-s="participant"]').forEach((c) => c.addEventListener('change', updatePerPerson));
        $('payer').addEventListener('change', updatePerPerson);
        $('customToggle').addEventListener('change', updatePerPerson);
        $('checkAll').addEventListener('click', () => { form.querySelectorAll('[data-s="participant"]').forEach((c) => { c.checked = true; }); updatePerPerson(); });
        $('checkNone').addEventListener('click', () => { form.querySelectorAll('[data-s="participant"]').forEach((c) => { c.checked = false; }); updatePerPerson(); });
        $('cancel').addEventListener('click', closeForm);
        $('submit').addEventListener('click', submit);
        const del = $('delete');
        if (del) del.addEventListener('click', () => removeExpense(expense));
        updatePerPerson();
        if (!expense) $('title').focus();
    }

    addBtn.addEventListener('click', () => {
        if (form.classList.contains('hidden') || editingId) openForm();
        else closeForm();
    });

    async function submit() {
        const title = $('title').value.trim() || '立て替え';
        const amount = Number($('amount').value.replace(/[^0-9]/g, '')) || 0;
        const payerId = $('payer').value;
        const participantIds = [...form.querySelectorAll('[data-s="participant"]:checked')].map((c) => c.value);
        if (!amount) return showModal('alert', '入力エラー', '金額を入力してください。');
        if (amount > MAX_AMOUNT) return showModal('alert', '入力エラー', `金額は${yen(MAX_AMOUNT)}までです。`);
        if (!payerId) return showModal('alert', '入力エラー', '立て替えた人を選んでください。');
        if (participantIds.length === 0) return showModal('alert', '入力エラー', '「誰の分？」を1人以上選んでください。');
        const fixedShares = readFixed();
        const fixedError = checkFixedShares(amount, participantIds, fixedShares);
        if (fixedError) return showModal('alert', '入力エラー', fixedError);
        const hasFixed = Object.keys(fixedShares).length > 0;

        const btn = $('submit');
        btn.disabled = true;
        btn.textContent = '保存中...';
        try {
            await ensureSignedIn();
            const data = { title, amount, payerId, participantIds, updatedAt: serverTimestamp() };
            if (editingId) {
                await updateDoc(doc(expensesRef, editingId), { ...data, fixedShares: hasFixed ? fixedShares : deleteField() });
            } else {
                await addDoc(expensesRef, { ...data, ...(hasFixed ? { fixedShares } : {}), createdAt: serverTimestamp() });
            }
            closeForm();
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '保存できませんでした。<br>通信状況を確認して、もう一度お試しください。');
            btn.disabled = false;
            btn.textContent = editingId ? '修正を保存する' : '記録する';
        }
    }

    async function removeExpense(expense) {
        const ok = await showModal('confirm', '記録の削除', `「${escapeHTML(expense.title)}」（${yen(expense.amount)}）の記録を削除しますか？`);
        if (!ok) return;
        try {
            await ensureSignedIn();
            await deleteDoc(doc(expensesRef, expense.id));
            closeForm();
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '削除できませんでした。');
        }
    }

    // ------------------------------------------
    // 精算済みにする／取り消す
    // ------------------------------------------
    let currentTransfers = [];
    async function markPaid(t) {
        // ほかの人がすでに精算済みにしていないか、最新の記録で確かめる（二重に記録しないように）
        if (!(await whenSynced())) return showModal('alert', 'エラー', '通信エラーが発生しました。もう一度お試しください。');
        if (!currentTransfers.some((x) => x.from === t.from && x.to === t.to && x.amount === t.amount)) {
            return showModal('alert', '精算方法が更新されました', '新しい記録が届いて、精算方法が変わりました。<br>画面の内容をもう一度確認してください。');
        }
        const ok = await showModal('confirm', '精算済みにする',
            `<b>${escapeHTML(nameOf(t.from))}</b> さんが <b>${escapeHTML(nameOf(t.to))}</b> さんに<br><b>${yen(t.amount)}</b> を払い終えた、として記録しますか？`);
        if (!ok) return;
        try {
            await ensureSignedIn();
            await addDoc(paymentsRef, { from: t.from, to: t.to, amount: t.amount, createdAt: serverTimestamp() });
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '保存できませんでした。もう一度お試しください。');
        }
    }

    async function undoPaid(p) {
        const ok = await showModal('confirm', '精算済みの取り消し', `${escapeHTML(nameOf(p.from))} → ${escapeHTML(nameOf(p.to))}（${yen(p.amount)}）の「精算済み」を取り消しますか？`);
        if (!ok) return;
        try {
            await ensureSignedIn();
            await deleteDoc(doc(paymentsRef, p.id));
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '取り消せませんでした。もう一度お試しください。');
        }
    }

    // 右に続きがある名前は、端をぼかして「スライドできる」とわかるようにする
    // （閉じてある欄は幅が0なので、開いて幅が変わったときにも調べ直す）
    const markMore = (el) => el.classList.toggle('is-more', el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    const slideObserver = new ResizeObserver((entries) => entries.forEach((x) => markMore(x.target)));
    function watchSlides() {
        slideObserver.disconnect();
        root.querySelectorAll('.slide').forEach((el) => {
            slideObserver.observe(el);
            el.addEventListener('scroll', () => markMore(el), { passive: true });
        });
    }

    // ------------------------------------------
    // 表示
    // ------------------------------------------
    function render() {
        if (!expenses || !payments) {
            $('transfers').innerHTML = SKELETON;
            $('expenses').innerHTML = SKELETON;
            return;
        }
        const noMembers = members.length === 0 && expenses.length === 0;
        addBtn.classList.toggle('hidden', noMembers);
        $('noMembers').classList.toggle('hidden', !noMembers || !emptyMembersMessage);
        if (noMembers && !form.classList.contains('hidden')) closeForm();

        const sum = expenses.reduce((s, e) => s + (e.amount || 0), 0);
        $('total').classList.toggle('hidden', expenses.length === 0);
        $('total').innerHTML = `
            <span class="text-sm font-bold text-stone-700">合計<span class="font-medium ml-2">${expenses.length}件</span></span>
            ${money(sum, 'text-3xl leading-none text-[#2B2523]')}`;
        // 使い方の説明は、記録が入るまでの間だけ（入ったあとは金額を上に出す）
        if ($('note')) $('note').classList.toggle('hidden', expenses.length > 0);
        $('editHint').classList.toggle('hidden', expenses.length === 0);

        const memberIds = members.map((m) => m.id);
        const balances = computeBalances(memberIds, expenses, payments);
        const transfers = computeTransfers(balances);
        currentTransfers = transfers;

        // ---- 精算方法 ----
// 「誰が → 誰に」。名前が長いときは、スマホでは2段にする（1段だと払う相手が隠れてしまうため）
        const arrow = '<span class="shrink-0 text-[#7B2C3A] mx-1.5">→</span>';
        const names = (x, cls) => {
            const [from, to] = [nameOf(x.from), nameOf(x.to)];
            const stack = from.length + to.length > 8;
            return `<span class="min-w-0 flex ${stack ? 'flex-col md:flex-row md:items-center' : 'items-center'} ${cls}">
                ${slide(escapeHTML(from), from)}
                <span class="min-w-0 flex items-center ${stack ? '-ml-1.5 md:ml-0' : ''}">${arrow}${slide(escapeHTML(to), to)}</span>
            </span>`;
        };
        let transfersHTML = '';
        if (expenses.length === 0) {
            transfersHTML = '<p class="text-sm text-stone-600 bg-white border border-stone-200 rounded-md px-3 py-3 text-center">立て替えを記録すると、誰が誰にいくら払えばよいかが表示されます。</p>';
        } else if (transfers.length === 0) {
            transfersHTML = '<p class="text-base font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-md px-3 py-4 text-center">精算はすべて完了しています</p>';
        } else {
            transfersHTML = `<div class="bg-white border border-stone-300 rounded-md divide-y divide-stone-200">${transfers.map((t, i) => `
                <div class="px-4 py-3 md:flex md:items-center md:gap-5">
                    <div class="flex items-center justify-between gap-3 md:flex-1">
                        ${names(t, 'text-base md:text-lg font-bold text-[#2B2523]')}
                        ${money(t.amount, 'shrink-0 text-2xl leading-tight text-[#7B2C3A]')}
                    </div>
                    <div class="mt-2 text-right md:mt-0">
                        <button type="button" data-pay="${i}" class="min-h-[40px] text-sm font-bold text-emerald-700 border border-emerald-700 bg-white hover:bg-emerald-700 hover:text-white px-3 rounded-md transition">精算済みにする</button>
                    </div>
                </div>`).join('')}</div>`;
        }
        const donePayments = [...payments].sort((a, b) => tsMillis(a.createdAt) - tsMillis(b.createdAt));
        if (donePayments.length) {
            transfersHTML += `
                <div class="mt-4 text-sm font-bold text-stone-600 pl-1 mb-1">精算済み</div>
                <div class="border border-stone-200 rounded-md divide-y divide-stone-200 bg-stone-50">${donePayments.map((p) => `
                    <div class="flex items-center justify-between gap-3 pl-4 pr-2 py-1 text-stone-600">
                        <span class="min-w-0 flex items-center gap-1"><span class="shrink-0 text-sm text-emerald-700 font-bold">✓</span>${names(p, 'text-sm font-medium')}</span>
                        <span class="shrink-0 flex items-center gap-2">
                            ${money(p.amount, 'text-base')}
                            <button type="button" data-undo="${escapeHTML(p.id)}" class="min-h-[40px] px-2 text-xs font-medium text-stone-600 hover:text-[#7B2C3A] underline underline-offset-2">取り消す</button>
                        </span>
                    </div>`).join('')}</div>`;
        }
        $('transfers').innerHTML = transfersHTML;

        // ---- 立て替えの記録 ----
        const sortedExpenses = [...expenses].sort((a, b) => tsMillis(a.createdAt) - tsMillis(b.createdAt));
        $('expenses').innerHTML = sortedExpenses.length ? `<div class="bg-white border border-stone-200 rounded-md divide-y divide-stone-200">${sortedExpenses.map((e) => {
            const ids = e.participantIds || [];
            const everyone = members.length > 0 && ids.length === members.length && members.every((m) => ids.includes(m.id));
            const who = everyone ? `全員（${ids.length}人）` : `${ids.map((id) => escapeHTML(nameOf(id))).join('、')}（${ids.length}人）`;
            const shares = e.fixedShares && Object.keys(e.fixedShares).length ? [...expenseShares(e)] : [];
            const longName = shares.some(([id]) => nameOf(id).length > 5); // 長い名前がいるときは、スマホでは1列にする
            return `
                <div role="button" tabindex="0" data-edit="${escapeHTML(e.id)}" class="cursor-pointer px-4 py-3 hover:bg-stone-50 transition">
                    <span class="flex items-start justify-between gap-3">
                        ${slide(escapeHTML(e.title), e.title, 'font-bold text-[#2B2523] text-base leading-7')}
                        ${money(e.amount, 'shrink-0 text-xl leading-7 text-[#2B2523]')}
                    </span>
                    <span class="flex flex-wrap gap-x-4 gap-y-0.5 text-sm font-medium text-stone-600 leading-snug mt-0.5">
                        <span class="break-all"><span class="font-bold text-[#2B2523]">${escapeHTML(nameOf(e.payerId))}</span> が立て替え</span>
                        <span class="break-all">${who}の分</span>
                    </span>
                    ${shares.length ? `
                    <span class="mt-2 grid ${longName ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-2 md:grid-cols-4'} gap-x-5 gap-y-1 bg-[#F4F1EA] rounded px-3 py-2 text-sm text-stone-700">
                        ${shares.map(([id, v]) => `<span class="flex justify-between gap-2 min-w-0">${slide(escapeHTML(nameOf(id)), nameOf(id), 'font-medium')}${money(v, 'shrink-0')}</span>`).join('')}
                    </span>` : ''}
                </div>`;
        }).join('')}</div>` : '<p class="text-sm text-stone-600 pl-1">まだ記録がありません。</p>';

        // ---- メンバーごとの内訳 ----
        const rows = [...balances.values()].filter((r) => memberIds.includes(r.id) || r.paid || r.owed || r.sent || r.received);
        $('balanceBox').classList.toggle('hidden', expenses.length === 0);
        $('balances').innerHTML = rows.map((r) => {
            const [label, color] = r.balance > 0 ? ['受け取る', 'text-emerald-700'] : r.balance < 0 ? ['払う', 'text-rose-700'] : ['', ''];
            return `
            <div class="px-4 py-3">
                <div class="flex items-center justify-between gap-3">
                    ${slide(escapeHTML(nameOf(r.id)), nameOf(r.id), 'text-base font-bold text-[#2B2523]')}
                    ${label
        ? `<span class="shrink-0 flex items-baseline gap-2 ${color}"><span class="text-sm font-bold">${label}</span>${money(Math.abs(r.balance), 'text-xl')}</span>`
        : '<span class="shrink-0 text-sm font-bold text-stone-600">精算済み</span>'}
                </div>
                <div class="mt-0.5 flex flex-wrap gap-x-4 text-sm font-medium text-stone-600"><span>立て替え ${yen(r.paid)}</span><span>負担 ${yen(r.owed)}</span></div>
            </div>`;
        }).join('');

        root.querySelectorAll('[data-pay]').forEach((b) => b.addEventListener('click', () => markPaid(transfers[Number(b.getAttribute('data-pay'))])));
        root.querySelectorAll('[data-undo]').forEach((b) => b.addEventListener('click', () => {
            const p = payments.find((x) => x.id === b.getAttribute('data-undo'));
            if (p) undoPaid(p);
        }));
        root.querySelectorAll('[data-edit]').forEach((b) => {
            const edit = async () => {
                await whenSynced();
                const e = expenses.find((x) => x.id === b.getAttribute('data-edit'));
                if (!e) return;
                openForm(e);
                form.scrollIntoView({ behavior: 'smooth', block: 'center' });
            };
            b.addEventListener('click', edit);
            b.addEventListener('keydown', (ev) => {
                if (ev.key !== 'Enter' && ev.key !== ' ') return;
                ev.preventDefault();
                edit();
            });
        });
        watchSlides();
    }

    const loadFailed = () => {
        if (expenses && payments) return;
        $('expenses').innerHTML = '<p class="text-xs text-rose-600 pl-1">記録の読み込みに失敗しました。ページを再読み込みしてください。</p>';
        $('transfers').innerHTML = '';
    };
    const received = () => {
        render();
        if (expenses && payments && onExpensesChange) onExpensesChange(expenses.length);
    };
    const live = [
        liveList(eventId, 'expenses', (list) => { expenses = list; received(); }, loadFailed),
        liveList(eventId, 'payments', (list) => { payments = list; received(); }, loadFailed),
    ];
    const whenSynced = async () => (await Promise.all(live.map((l) => l.whenSynced()))).every(Boolean);

    return {
        whenSynced,
        // selectable: 対象に選べる人 / names: 名前の一覧（選べない人も含む）
        setMembers(selectable, names = null) {
            members = selectable;
            nameMap = new Map(names || selectable.map((m) => [m.id, m.name]));
            selectable.forEach((m) => nameMap.set(m.id, m.name));
            render();
        },
        // 記録に使われているメンバー（メンバーを消すときの確認用）
        usedMemberIds() {
            const used = new Set();
            (expenses || []).forEach((e) => { used.add(e.payerId); (e.participantIds || []).forEach((id) => used.add(id)); });
            (payments || []).forEach((p) => { used.add(p.from); used.add(p.to); });
            return used;
        },
    };
}
