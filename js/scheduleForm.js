// 日程調整の入力フォーム（新規作成・編集で共通）
import {
    escapeHTML, randomName, randomId, generateTimeOptions, computeExpireAt, computeDeadlineAt, RETENTION_DAYS, DAY_MS,
} from './utils.js';
import { svgChevron, svgPlus, svgTrash } from './ui.js';

export const MAX_CANDIDATES = 30;

const inputCls = "w-full border border-stone-300 rounded-md p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white transition";
const labelCls = "block font-bold mb-1 text-stone-700";

function candidateRowHTML(c = {}) {
    return `
        <div class="cand-row flex items-center gap-1.5 md:gap-2 w-full min-w-0" data-id="${escapeHTML(c.id || randomId())}">
            <input type="date" class="cand-date appearance-none flex-1 min-w-0 border border-stone-300 rounded-md p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white transition" value="${escapeHTML(c.date || '')}" aria-label="候補日">
            <div class="relative w-[6.5rem] md:w-32 shrink-0">
                <select class="cand-time appearance-none pr-7 w-full border border-stone-300 rounded-md p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white transition" aria-label="開始時間">${generateTimeOptions(c.startTime || '').replace('>未選択<', '>時間なし<')}</select>
                <div class="pointer-events-none absolute inset-y-0 right-0 flex items-center px-1.5 text-stone-500">${svgChevron}</div>
            </div>
            <button type="button" class="cand-del p-1 shrink-0" aria-label="この候補を削除">${svgTrash}</button>
        </div>`;
}

// ev: 既存の日程調整のデータ（新規作成時は空）
export function scheduleFormHTML(ev = {}, { includePin = false } = {}) {
    const hasDeadline = !!ev.deadline;
    const deadlineGroup = randomName();
    const candidates = ev.candidates && ev.candidates.length ? ev.candidates : [{}, {}, {}];

    return `
        <div class="space-y-4 text-sm w-full min-w-0">
            <div>
                <label class="${labelCls}">イベント名 <span class="text-[#7B2C3A]">*</span></label>
                <input type="text" data-f="name" name="${randomName()}" autocomplete="new-password" maxlength="200" class="${inputCls}" value="${escapeHTML(ev.name || '')}">
            </div>

            <div class="bg-[#F4F1EA] p-3 border border-stone-200 rounded-md">
                <label class="${labelCls}">候補日 <span class="text-[#7B2C3A]">*</span> <span class="text-xs font-normal text-stone-500">（開始時間は任意）</span></label>
                <div data-f="candidateList" class="space-y-2 w-full">${candidates.map(candidateRowHTML).join('')}</div>
                <button type="button" data-f="addCandidate" class="text-xs text-[#7B2C3A] font-bold border border-[#7B2C3A] bg-white px-3 py-1.5 rounded-md hover:bg-[#7B2C3A] hover:text-white transition mt-2">${svgPlus} 候補日を追加</button>
                <p class="text-xs text-stone-500 mt-1.5">※追加すると、前の候補の翌日・同じ時間が入ります。候補は${MAX_CANDIDATES}個まで。</p>
            </div>

            <div>
                <label class="${labelCls}">場所 <span class="text-xs font-normal text-stone-500">（決まっていれば）</span></label>
                <input type="text" data-f="location" name="${randomName()}" autocomplete="new-password" maxlength="500" class="${inputCls}" value="${escapeHTML(ev.location || '')}">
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
                <p class="text-xs text-stone-500 mt-1">※締切日の23:59を過ぎると、回答の登録・変更ができなくなります（管理者は変更できます）。</p>
            </div>

            <div>
                <label class="${labelCls}">詳細・備考</label>
                <textarea data-f="description" name="${randomName()}" autocomplete="new-password" maxlength="10000" class="${inputCls} h-24">${escapeHTML(ev.description || '')}</textarea>
            </div>

            ${includePin ? `
            <div class="border-t border-stone-200 pt-4 mt-4">
                <label class="block font-bold mb-1 text-[#2B2523]">管理用パスワード（数字4桁） <span class="text-[#7B2C3A]">*</span></label>
                <p class="text-xs text-stone-600 mb-2 leading-relaxed">日程の決定・編集・削除に使います。作った端末では入力を省略できますが、ほかの端末で操作するときや削除するときに必要なので、メモしておいてください。</p>
                <input type="text" inputmode="numeric" pattern="[0-9]*" data-f="pin" name="${randomName()}" maxlength="4" autocomplete="new-password" class="w-1/2 md:w-1/3 border border-stone-300 rounded-md p-2 text-base focus:outline-none focus:border-[#7B2C3A] tracking-widest bg-white transition text-center">
            </div>
            ` : ''}

            <p class="text-xs text-stone-500 leading-relaxed">※日程調整と回答は、最後の候補日から${RETENTION_DAYS}日後に自動で削除されます。</p>
        </div>
    `;
}

const field = (root, name) => root.querySelector(`[data-f="${name}"]`);

function nextDay(dateStr) {
    const d = new Date(new Date(`${dateStr}T00:00:00Z`).getTime() + DAY_MS);
    return d.toISOString().slice(0, 10);
}

export function setupScheduleForm(root) {
    const list = field(root, 'candidateList');

    list.addEventListener('click', (e) => {
        const del = e.target.closest('.cand-del');
        if (!del) return;
        if (list.querySelectorAll('.cand-row').length <= 1) return; // 最低1つは残す
        del.closest('.cand-row').remove();
    });

    field(root, 'addCandidate').addEventListener('click', () => {
        const rows = list.querySelectorAll('.cand-row');
        if (rows.length >= MAX_CANDIDATES) return;
        // 直前の候補の翌日・同じ時間を入れておく（入力の手間を減らす）
        const last = rows[rows.length - 1];
        const lastDate = last ? last.querySelector('.cand-date').value : '';
        const lastTime = last ? last.querySelector('.cand-time').value : '';
        list.insertAdjacentHTML('beforeend', candidateRowHTML({ date: lastDate ? nextDay(lastDate) : '', startTime: lastTime }));
    });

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
}

// 入力内容を読み取って検証する
// 戻り値: { error: 'メッセージ' } または { data, pin }
export function readScheduleForm(root, { includePin = false } = {}) {
    const val = (name) => field(root, name).value;
    const name = val('name').trim();
    if (!name) return { error: 'イベント名を入力してください。' };

    // 空欄を除き、同じ日時の重複を除いて、日付・時間の順に並べる
    const seen = new Set();
    const candidates = [];
    root.querySelectorAll('.cand-row').forEach((row) => {
        const date = row.querySelector('.cand-date').value;
        const startTime = row.querySelector('.cand-time').value;
        if (!date) return;
        const key = `${date} ${startTime}`;
        if (seen.has(key)) return;
        seen.add(key);
        candidates.push({ id: row.getAttribute('data-id'), date, startTime });
    });
    if (candidates.length === 0) return { error: '候補日を1つ以上入力してください。' };
    if (candidates.length > MAX_CANDIDATES) return { error: `候補日は${MAX_CANDIDATES}個までです。` };
    candidates.sort((a, b) => `${a.date} ${a.startTime || '00:00'}`.localeCompare(`${b.date} ${b.startTime || '00:00'}`));

    // 自動削除は、最後の候補日から数える
    const expireAt = computeExpireAt(candidates[candidates.length - 1].date);
    if (expireAt <= new Date()) {
        return { error: `${RETENTION_DAYS}日以上前の日付だけでは作成できません。` };
    }

    const useDeadline = root.querySelector('[data-f="deadlineMode"]:checked').value === 'date';
    const deadline = useDeadline ? val('deadline') : '';
    if (useDeadline && !deadline) return { error: '回答締切の日付を選択してください。<br>（締切を設けない場合は「無期限」を選んでください）' };

    let pin = null;
    if (includePin) {
        pin = val('pin');
        if (!/^[0-9]{4}$/.test(pin)) return { error: 'パスワードは数字4桁で入力してください。' };
    }

    return {
        pin,
        data: {
            type: 'schedule',
            name,
            candidates,
            location: val('location').trim(),
            description: val('description'),
            deadline,
            deadlineAt: computeDeadlineAt(deadline),
            expireAt,
        },
    };
}
