// 割り勘の入力フォーム（新規作成・編集で共通）
import { escapeHTML, randomName, randomId, computeExpireAt, RETENTION_DAYS } from './utils.js';
import { svgPlus, svgTrash } from './ui.js';

export const MAX_MEMBERS = 50;

const inputCls = "w-full border border-stone-300 rounded-md p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white transition";
const labelCls = "block font-bold mb-1 text-stone-700";

function memberRowHTML(m = {}) {
    return `
        <div class="member-row flex items-center gap-1.5 w-full min-w-0" data-id="${escapeHTML(m.id || randomId())}">
            <input type="text" class="member-name flex-1 min-w-0 border border-stone-300 rounded-md p-2 text-base focus:outline-none focus:border-[#7B2C3A] bg-white transition" maxlength="50" placeholder="名前" value="${escapeHTML(m.name || '')}" name="${randomName()}" autocomplete="off">
            <button type="button" class="member-del p-1 shrink-0" aria-label="このメンバーを削除">${svgTrash}</button>
        </div>`;
}

export function warikanFormHTML(ev = {}, { includePin = false } = {}) {
    const members = ev.members && ev.members.length ? ev.members : [{}, {}, {}];
    return `
        <div class="space-y-4 text-sm w-full min-w-0">
            <div>
                <label class="${labelCls}">名前 <span class="text-[#7B2C3A]">*</span> <span class="text-xs font-normal text-stone-500">（例：京都旅行、BBQ）</span></label>
                <input type="text" data-f="name" name="${randomName()}" autocomplete="new-password" maxlength="200" class="${inputCls}" value="${escapeHTML(ev.name || '')}">
            </div>

            <div class="bg-[#F4F1EA] p-3 border border-stone-200 rounded-md">
                <label class="${labelCls}">メンバー <span class="text-[#7B2C3A]">*</span> <span class="text-xs font-normal text-stone-500">（2人以上）</span></label>
                <div data-f="memberList" class="space-y-2 w-full md:w-2/3">${members.map(memberRowHTML).join('')}</div>
                <button type="button" data-f="addMember" class="text-xs text-[#7B2C3A] font-bold border border-[#7B2C3A] bg-white px-3 py-1.5 rounded-md hover:bg-[#7B2C3A] hover:text-white transition mt-2">${svgPlus} メンバーを追加</button>
            </div>

            <div>
                <label class="${labelCls}">日にち <span class="text-xs font-normal text-stone-500">（任意。旅行なら最終日）</span></label>
                <input type="date" data-f="date" name="${randomName()}" class="appearance-none min-w-0 w-full md:w-1/2 ${inputCls}" value="${escapeHTML(ev.date || '')}">
            </div>

            <div>
                <label class="${labelCls}">メモ</label>
                <textarea data-f="description" name="${randomName()}" autocomplete="new-password" maxlength="10000" class="${inputCls} h-20">${escapeHTML(ev.description || '')}</textarea>
            </div>

            ${includePin ? `
            <div class="border-t border-stone-200 pt-4 mt-4">
                <label class="block font-bold mb-1 text-[#2B2523]">管理用パスワード（数字4桁） <span class="text-[#7B2C3A]">*</span></label>
                <p class="text-xs text-stone-600 mb-2 leading-relaxed">名前・メンバーの編集や削除に使います。作った端末では入力を省略できますが、ほかの端末で操作するときや削除するときに必要なので、メモしておいてください。</p>
                <input type="text" inputmode="numeric" pattern="[0-9]*" data-f="pin" name="${randomName()}" maxlength="4" autocomplete="new-password" class="w-1/2 md:w-1/3 border border-stone-300 rounded-md p-2 text-base focus:outline-none focus:border-[#7B2C3A] tracking-widest bg-white transition text-center">
            </div>
            ` : ''}

            <p class="text-xs text-stone-500 leading-relaxed">※割り勘のページと記録は、日にちから${RETENTION_DAYS}日後（日にちを入れない場合は作成・最終編集日から${RETENTION_DAYS}日後）に自動で削除されます。</p>
        </div>
    `;
}

const field = (root, name) => root.querySelector(`[data-f="${name}"]`);

export function setupWarikanForm(root) {
    const list = field(root, 'memberList');
    list.addEventListener('click', (e) => {
        const del = e.target.closest('.member-del');
        if (!del) return;
        if (list.querySelectorAll('.member-row').length <= 1) return;
        del.closest('.member-row').remove();
    });
    field(root, 'addMember').addEventListener('click', () => {
        if (list.querySelectorAll('.member-row').length >= MAX_MEMBERS) return;
        list.insertAdjacentHTML('beforeend', memberRowHTML());
        list.lastElementChild.querySelector('input').focus();
    });
    const pin = field(root, 'pin');
    if (pin) pin.addEventListener('input', () => { pin.value = pin.value.replace(/[^0-9]/g, ''); });
}

// 戻り値: { error } または { data, pin }
export function readWarikanForm(root, { includePin = false } = {}) {
    const name = field(root, 'name').value.trim();
    if (!name) return { error: '名前を入力してください。' };

    const members = [];
    const seen = new Set();
    let duplicate = '';
    root.querySelectorAll('.member-row').forEach((row) => {
        const n = row.querySelector('.member-name').value.trim();
        if (!n) return;
        if (seen.has(n)) { duplicate = n; return; }
        seen.add(n);
        members.push({ id: row.getAttribute('data-id'), name: n });
    });
    if (duplicate) return { error: `「${escapeHTML(duplicate)}」が2人います。<br>区別できるように名前を変えてください（例：山田A、山田B）。` };
    if (members.length < 2) return { error: 'メンバーを2人以上入力してください。' };
    if (members.length > MAX_MEMBERS) return { error: `メンバーは${MAX_MEMBERS}人までです。` };

    const date = field(root, 'date').value;
    const expireAt = computeExpireAt(date);
    if (expireAt <= new Date()) return { error: `${RETENTION_DAYS}日以上前の日付は設定できません。` };

    let pin = null;
    if (includePin) {
        pin = field(root, 'pin').value;
        if (!/^[0-9]{4}$/.test(pin)) return { error: 'パスワードは数字4桁で入力してください。' };
    }

    return {
        pin,
        data: {
            type: 'warikan',
            name,
            members,
            date,
            description: field(root, 'description').value,
            expireAt,
        },
    };
}
