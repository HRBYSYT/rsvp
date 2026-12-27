// 画面まわりの共通部品（モーダル・アイコン・コピー）
import { escapeHTML } from './utils.js';

export function setupBaseLayout(appDiv) {
    document.body.className = "bg-[#EFECE6] min-h-screen text-[#2B2523] font-sans antialiased selection:bg-[#7B2C3A] selection:text-white relative overflow-x-hidden text-[15px] md:text-base";
    appDiv.className = "bg-[#FCFBF7] px-4 py-5 md:p-7 border border-[#E4DED3] border-t-[6px] border-t-[#7B2C3A] rounded-lg shadow-[0_18px_40px_-24px_rgba(43,37,35,0.35)] w-full max-w-4xl mx-auto mt-2 md:mt-6 mb-10";

    document.body.insertAdjacentHTML('beforeend', `
        <div id="customModal" class="fixed inset-0 z-50 flex items-center justify-center bg-stone-900 bg-opacity-60 hidden backdrop-blur-sm transition-opacity px-4">
            <div class="bg-white rounded-md shadow-2xl p-5 w-full max-w-sm">
                <h3 id="modalTitle" class="font-bold text-base md:text-lg mb-3 text-[#7B2C3A] border-b border-stone-200 pb-2"></h3>
                <div id="modalMessage" class="text-sm text-stone-700 mb-4 leading-relaxed"></div>
                <input type="text" id="modalInput" class="hidden w-full border border-stone-300 p-2 rounded-md mb-4 focus:border-[#7B2C3A] focus:outline-none text-center tracking-widest text-lg bg-stone-50" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off">
                <div class="flex justify-end gap-2">
                    <button id="modalCancelBtn" type="button" class="px-4 py-2 bg-stone-200 text-stone-700 rounded-md text-xs md:text-sm font-bold hover:bg-stone-300 transition">キャンセル</button>
                    <button id="modalOkBtn" type="button" class="px-4 py-2 bg-[#7B2C3A] text-white rounded-md text-xs md:text-sm font-bold hover:bg-[#5A1F29] transition shadow-md">OK</button>
                </div>
            </div>
        </div>
    `);
}

// type: 'alert' | 'confirm' | 'prompt'
// message は HTML として表示される。利用者の入力を含める場合は必ず escapeHTML すること
export function showModal(type, title, message) {
    return new Promise((resolve) => {
        const modal = document.getElementById('customModal');
        const titleEl = document.getElementById('modalTitle');
        const messageEl = document.getElementById('modalMessage');
        const inputEl = document.getElementById('modalInput');
        const cancelBtn = document.getElementById('modalCancelBtn');
        const okBtn = document.getElementById('modalOkBtn');

        titleEl.textContent = title;
        messageEl.innerHTML = message;

        if (type === 'prompt') {
            inputEl.classList.remove('hidden');
            inputEl.value = '';
            setTimeout(() => inputEl.focus(), 100);
            inputEl.oninput = (e) => { e.target.value = e.target.value.replace(/[^0-9]/g, ''); };
            inputEl.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) okBtn.click(); };
            cancelBtn.classList.remove('hidden');
        } else if (type === 'alert') {
            inputEl.classList.add('hidden');
            cancelBtn.classList.add('hidden');
        } else {
            inputEl.classList.add('hidden');
            cancelBtn.classList.remove('hidden');
        }

        modal.classList.remove('hidden');
        if (type !== 'prompt') setTimeout(() => okBtn.focus(), 50);

        const cleanup = () => {
            modal.classList.add('hidden');
            cancelBtn.onclick = null;
            okBtn.onclick = null;
            inputEl.onkeydown = null;
        };
        cancelBtn.onclick = () => { cleanup(); resolve(null); };
        okBtn.onclick = () => {
            const val = type === 'prompt' ? inputEl.value : true;
            cleanup();
            resolve(val);
        };
    });
}

// クリップボードへのコピー。古いブラウザ・LINE等のアプリ内ブラウザ向けの予備手段つき
export async function copyText(text) {
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch (e) { /* 下の方法を試す */ }
    try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        ta.style.fontSize = '16px'; // iOSで画面が拡大されないように
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, text.length);
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
    } catch (e) {
        return false;
    }
}

// コピーに失敗したときに、手動でコピーしてもらうための表示
export function showManualCopy(text) {
    return showModal('alert', 'URLをコピー',
        `自動でコピーできませんでした。下のURLを長押し（または選択）してコピーしてください。
         <div class="mt-3 p-2 bg-stone-100 border border-stone-200 rounded-md break-all select-all text-xs">${escapeHTML(text)}</div>`);
}

// ==========================================
// 各種SVGアイコン
// ==========================================
export const svgChevron = `<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>`;
export const svgEdit = `<svg class="w-3 h-3 md:w-4 md:h-4 inline-block mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"></path></svg>`;
export const svgSearch = `<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>`;
export const svgPlus = `<svg class="w-3 h-3 inline-block mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M12 4v16m8-8H4"></path></svg>`;
export const svgTrash = `<svg class="w-4 h-4 md:w-5 md:h-5 text-stone-500 hover:text-red-500 cursor-pointer" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>`;
export const svgDrag = `<svg class="w-4 h-4 md:w-5 md:h-5 text-stone-500 cursor-grab touch-none" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8h16M4 16h16"></path></svg>`;
export const svgCalendar = `<svg class="w-3.5 h-3.5 inline-block mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"></path></svg>`;
export const svgMaru = `<svg viewBox="0 0 24 24" class="w-4 h-4 inline-block text-emerald-700" fill="none" stroke="currentColor" stroke-width="3"><circle cx="12" cy="12" r="8"></circle></svg>`;
export const svgSankaku = `<svg viewBox="0 0 24 24" class="w-4 h-4 inline-block text-amber-600" fill="none" stroke="currentColor" stroke-width="3"><path d="M12 4L3 19h18L12 4z" stroke-linejoin="round"></path></svg>`;
export const svgBatsu = `<svg viewBox="0 0 24 24" class="w-4 h-4 inline-block text-rose-600" fill="none" stroke="currentColor" stroke-width="3"><path d="M7 7l10 10M17 7L7 17" stroke-linecap="round"></path></svg>`;
export const svgDash = `<svg viewBox="0 0 24 24" class="w-4 h-4 inline-block text-stone-500" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12h14" stroke-linecap="round"></path></svg>`;

// 届くまでの仮の表示（すぐ届けば見えないまま終わる。見た目は src/input.css の .skeleton）
export const SKELETON = '<div class="skeleton" aria-hidden="true"><i></i><i></i><i></i></div><p class="sr-only">読み込み中</p>';
