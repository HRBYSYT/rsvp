// イベントの入力フォーム（新規作成・編集で共通）
import Sortable from 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.1/modular/sortable.esm.js';
import {
    escapeHTML, randomName, normalizeShopUrl, generateTimeOptions, formatFeeInput,
    computeExpireAt, computeDeadlineAt, RETENTION_DAYS,
} from './utils.js';
import { svgChevron, svgPlus, svgTrash, svgDrag } from './ui.js';

const inputCls = "w-full border border-stone-300 rounded-md p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white transition";
const labelCls = "block font-bold mb-1 text-stone-700";

function createCategoryInputRow(value = '') {
    const row = document.createElement('div');
    row.className = "flex items-center gap-1 md:gap-2 category-row bg-white p-1 rounded-md border border-transparent hover:border-stone-200 transition w-full min-w-0";
    row.innerHTML = `
        <span class="drag-handle p-1 shrink-0">${svgDrag}</span>
        <input type="text" data-original-value="${escapeHTML(value)}" class="cat-input flex-1 min-w-0 border border-stone-300 rounded-md p-1.5 md:p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-stone-50 focus:bg-white transition" value="${escapeHTML(value)}" maxlength="50">
        <button type="button" class="cat-del ml-1 p-1 shrink-0" aria-label="この枠を削除">${svgTrash}</button>
    `;
    row.querySelector('.cat-del').addEventListener('click', () => row.remove());
    return row;
}

// ev: 既存イベントのデータ（新規作成時は空）
// collapsible: 場所・参加費などの任意の項目を「詳細を追加」の中にしまう（新規作成時）
export function eventFormHTML(ev = {}, { includePin = false, collapsible = false } = {}) {
    const hasCategories = (ev.categories || []).length > 0;
    const hasDeadline = !!ev.deadline;
    const deadlineGroup = randomName();
    const feeValue = ev.fee ? formatFeeInput(ev.fee) : '';

    return `
        <div class="space-y-4 text-sm w-full min-w-0">
            <div>
                <label class="${labelCls}">イベント名 <span class="text-[#7B2C3A]">*</span></label>
                <input type="text" data-f="name" name="${randomName()}" autocomplete="new-password" maxlength="200" class="${inputCls}" value="${escapeHTML(ev.name || '')}">
            </div>

            <div class="grid grid-cols-2 md:grid-cols-3 gap-3">
                <div class="col-span-2 md:col-span-1">
                    <label class="${labelCls}">日にち <span class="font-normal text-xs text-stone-500">（未定なら空欄）</span></label>
                    <input type="date" data-f="date" name="${randomName()}" class="appearance-none min-w-0 ${inputCls}" value="${escapeHTML(ev.date || '')}">
                </div>
                <div>
                    <label class="${labelCls}">開始時間</label>
                    <div class="relative">
                        <select data-f="startTime" name="${randomName()}" class="appearance-none pr-8 ${inputCls}">${generateTimeOptions(ev.startTime || '')}</select>
                        <div class="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-stone-500">${svgChevron}</div>
                    </div>
                </div>
                <div>
                    <label class="${labelCls}">終了時間</label>
                    <div class="relative">
                        <select data-f="endTime" name="${randomName()}" class="appearance-none pr-8 ${inputCls}">${generateTimeOptions(ev.endTime || '', ev.startTime || null)}</select>
                        <div class="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-stone-500">${svgChevron}</div>
                    </div>
                </div>
            </div>

            ${collapsible ? `<details data-f="more" class="group rounded-lg border border-stone-200 bg-white">
                <summary class="flex items-center justify-between gap-3 cursor-pointer select-none list-none px-4 py-3 min-h-[52px] [&::-webkit-details-marker]:hidden">
                    <span>
                        <span class="block font-bold text-[#2B2523]">詳細を追加</span>
                        <span class="block text-xs text-stone-500 mt-0.5">場所・参加費・回答締切・カテゴリー・備考（あとからでも入れられます）</span>
                    </span>
                    <span class="shrink-0 text-[#7B2C3A] text-lg leading-none transition-transform group-open:rotate-45" aria-hidden="true">＋</span>
                </summary>
                <div class="space-y-4 px-4 pb-4 pt-1 border-t border-stone-100">` : ''}
            <div>
                <label class="${labelCls}">参加費</label>
                <div class="flex items-center gap-2">
                    <input type="text" inputmode="numeric" pattern="[0-9]*" data-f="fee" name="${randomName()}" autocomplete="new-password" class="w-1/2 md:w-1/4 border border-stone-300 rounded-md p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white transition text-right" value="${escapeHTML(feeValue)}">
                    <span class="text-stone-700 font-bold">円</span>
                </div>
            </div>

            <div class="bg-[#F4F1EA] p-3 border border-stone-200 rounded-md space-y-3">
                <div>
                    <label class="${labelCls}">場所</label>
                    <input type="text" data-f="location" name="${randomName()}" autocomplete="new-password" maxlength="500" class="${inputCls}" value="${escapeHTML(ev.location || '')}">
                </div>
                <div>
                    <label class="${labelCls}">住所 <span class="text-xs font-normal text-stone-500">（自動でマップのリンクになります）</span></label>
                    <input type="text" data-f="address" name="${randomName()}" autocomplete="new-password" maxlength="500" class="${inputCls}" value="${escapeHTML(ev.address || '')}">
                </div>
                <div>
                    <label class="${labelCls}">お店のURL <span class="text-xs font-normal text-stone-500">（食べログ・公式サイトなど）</span></label>
                    <input type="url" inputmode="url" data-f="shopUrl" name="${randomName()}" autocomplete="off" placeholder="https://" maxlength="2000" class="${inputCls}" value="${escapeHTML(ev.shopUrl || '')}">
                </div>
            </div>

            <div class="bg-white p-3 border border-stone-200 rounded-md">
                <label class="${labelCls}">回答締切</label>
                <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <label class="flex items-center gap-1 cursor-pointer text-stone-700 select-none">
                        <input type="radio" name="${deadlineGroup}" data-f="deadlineMode" value="none" class="accent-[#7B2C3A]" ${hasDeadline ? '' : 'checked'}> 無期限
                    </label>
                    <label class="flex items-center gap-1 cursor-pointer text-stone-700 select-none">
                        <input type="radio" name="${deadlineGroup}" data-f="deadlineMode" value="date" class="accent-[#7B2C3A]" ${hasDeadline ? 'checked' : ''}> 日付を指定
                    </label>
                    <input type="date" data-f="deadline" name="${randomName()}" class="appearance-none min-w-0 border border-stone-300 rounded-md p-1.5 text-base focus:outline-none focus:border-[#7B2C3A] bg-white transition disabled:bg-stone-100 disabled:text-stone-500" value="${escapeHTML(ev.deadline || '')}" ${hasDeadline ? '' : 'disabled'}>
                </div>
                <p class="text-xs text-stone-500 mt-1">※締切日の23:59を過ぎると、出欠の登録・変更ができなくなります（管理者は変更できます）。</p>
            </div>

            <div class="bg-white p-3 border border-stone-200 rounded-md w-full min-w-0 overflow-hidden">
                <label class="flex items-center gap-2 cursor-pointer font-bold text-stone-700 select-none">
                    <input type="checkbox" data-f="useCategories" class="accent-[#7B2C3A] w-4 h-4 cursor-pointer" ${hasCategories ? 'checked' : ''}> 名簿にカテゴリーを追加する
                </label>
                <div data-f="categoryArea" class="${hasCategories ? '' : 'hidden'} mt-3 space-y-2 pl-1 md:pl-4 border-l-2 border-stone-200 w-full">
                    <div data-f="categoryList" class="space-y-1 w-full md:w-2/3 min-w-0"></div>
                    <button type="button" data-f="addCategory" class="text-xs text-[#7B2C3A] font-bold border border-[#7B2C3A] px-3 py-1.5 rounded-md hover:bg-[#7B2C3A] hover:text-white transition mt-1 ml-6 md:ml-8">${svgPlus} 枠を追加</button>
                </div>
            </div>

            <div>
                <label class="${labelCls}">詳細・備考</label>
                <textarea data-f="description" name="${randomName()}" autocomplete="new-password" maxlength="10000" class="${inputCls} h-24">${escapeHTML(ev.description || '')}</textarea>
            </div>

            ${collapsible ? `</div></details>` : ''}

            ${includePin ? `
            <div class="border-t border-stone-200 pt-4 mt-4">
                <label class="block font-bold mb-1 text-[#2B2523]">管理用パスワード（数字4桁） <span class="text-[#7B2C3A]">*</span></label>
                <p class="text-xs text-stone-600 mb-2 leading-relaxed">あとで内容を編集・削除するときに使います。作ったこの端末では入力を省略できますが、ほかの端末で編集するときに必要なので、メモしておいてください。</p>
                <input type="text" inputmode="numeric" pattern="[0-9]*" data-f="pin" name="${randomName()}" maxlength="4" autocomplete="new-password" class="w-1/2 md:w-1/3 border border-stone-300 rounded-md p-2 text-base focus:outline-none focus:border-[#7B2C3A] tracking-widest bg-white transition text-center">
            </div>
            ` : ''}

            <p class="text-xs text-stone-500 leading-relaxed">※イベントと名簿は、予定日から${RETENTION_DAYS}日後（日にち未定の場合は作成・最終編集日から${RETENTION_DAYS}日後）に自動で削除されます。</p>
        </div>
    `;
}

const field = (root, name) => root.querySelector(`[data-f="${name}"]`);

export function setupEventForm(root, ev = {}) {
    const startSel = field(root, 'startTime');
    const endSel = field(root, 'endTime');
    startSel.addEventListener('change', () => {
        endSel.innerHTML = generateTimeOptions(endSel.value, startSel.value);
    });

    const fee = field(root, 'fee');
    fee.addEventListener('input', () => { fee.value = formatFeeInput(fee.value); });

    const pin = field(root, 'pin');
    if (pin) pin.addEventListener('input', () => { pin.value = pin.value.replace(/[^0-9]/g, ''); });

    const deadlineInput = field(root, 'deadline');
    root.querySelectorAll('[data-f="deadlineMode"]').forEach((radio) => {
        radio.addEventListener('change', () => {
            const useDate = root.querySelector('[data-f="deadlineMode"]:checked').value === 'date';
            deadlineInput.disabled = !useDate;
            if (useDate && !deadlineInput.value) deadlineInput.focus();
        });
    });

    const catList = field(root, 'categoryList');
    const categories = ev.categories || [];
    if (categories.length > 0) {
        categories.forEach((c) => catList.appendChild(createCategoryInputRow(c)));
    } else {
        catList.appendChild(createCategoryInputRow());
        catList.appendChild(createCategoryInputRow());
    }
    new Sortable(catList, { animation: 150, handle: '.drag-handle', ghostClass: 'opacity-50' });

    field(root, 'useCategories').addEventListener('change', (e) => {
        field(root, 'categoryArea').classList.toggle('hidden', !e.target.checked);
    });
    field(root, 'addCategory').addEventListener('click', () => {
        const row = createCategoryInputRow();
        catList.appendChild(row);
        row.querySelector('input').focus();
    });
}

// 入力内容を読み取って検証する
// 戻り値: { error: 'メッセージ' } または { data, pin, categoryUpdates }
export function readEventForm(root, { includePin = false } = {}) {
    const val = (name) => field(root, name).value;
    const name = val('name').trim();
    if (!name) return { error: 'イベント名を入力してください。' };

    const shopUrl = normalizeShopUrl(val('shopUrl'));
    if (shopUrl === null) return { error: 'お店のURLが正しくありません。<br>「https://」から始まるURLを入力してください。' };

    const date = val('date');
    const expireAt = computeExpireAt(date);
    if (expireAt <= new Date()) {
        return { error: `予定日から${RETENTION_DAYS}日以上前の日付は設定できません。` };
    }

    const useDeadline = root.querySelector('[data-f="deadlineMode"]:checked').value === 'date';
    const deadline = useDeadline ? val('deadline') : '';
    if (useDeadline && !deadline) return { error: '回答締切の日付を選択してください。<br>（締切を設けない場合は「無期限」を選んでください）' };

    let pin = null;
    if (includePin) {
        pin = val('pin');
        if (!/^[0-9]{4}$/.test(pin)) return { error: 'パスワードは数字4桁で入力してください。' };
    }

    const feeDigits = val('fee').replace(/[^0-9]/g, '');
    const categories = [];
    const categoryUpdates = [];
    if (field(root, 'useCategories').checked) {
        root.querySelectorAll('[data-f="categoryList"] .cat-input').forEach((inp) => {
            const v = inp.value.trim();
            const original = inp.getAttribute('data-original-value');
            if (v && !categories.includes(v)) {
                categories.push(v);
                if (original && original !== v) categoryUpdates.push({ old: original, new: v });
            }
        });
    }

    return {
        pin,
        categoryUpdates,
        data: {
            name,
            date,
            startTime: val('startTime'),
            endTime: val('endTime'),
            fee: feeDigits ? `${Number(feeDigits).toLocaleString()}円` : '',
            location: val('location').trim(),
            address: val('address').trim(),
            shopUrl,
            description: val('description'),
            categories,
            deadline,
            deadlineAt: computeDeadlineAt(deadline),
            expireAt,
        },
    };
}
