// イベントページの共通部品（カレンダーに追加・URLコピー）
import { escapeHTML } from './utils.js';
import { showModal, copyText } from './ui.js';
import { ICS_ENDPOINT } from './config.js';
import {
    googleCalendarUrl, buildIcs, icsDataUrl, isIOS, isIOSNonSafari, isLineInAppBrowser, withOpenExternalBrowser,
} from './share.js';

// 小さめのボタン（カレンダー追加など）。押しやすいよう高さは 40px 以上
export const btnSm = "inline-flex items-center min-h-[40px] px-3.5 text-sm font-bold rounded-md border border-stone-300 bg-white text-stone-700 hover:border-[#7B2C3A] hover:text-[#7B2C3A] transition whitespace-nowrap";

// ev: { name, date, startTime, endTime, location, ... }。日にち未定なら空文字
// カレンダー追加のリンク（控えめな文字リンク。押せる範囲は上下に広げてある）
const calLink = "inline-block py-2 font-bold text-[#7B2C3A] underline underline-offset-4 decoration-[#7B2C3A]/40 hover:decoration-[#7B2C3A]";

export function calendarSectionHTML(ev, id, eventUrl) {
    const googleUrl = googleCalendarUrl(ev, eventUrl);
    if (!googleUrl) return '';

    // iPhone の Safari は、ページ内で作った予定データ（data URL）を開けないため、
    // Google Apps Script（gas/calendar.gs）が配信する本物の .ics ファイルを開く。
    // iPhone 以外は、ページ内で作った .ics をファイルとして保存させる
    const useIcsEndpoint = isIOS() && !!ICS_ENDPOINT;
    const icsHref = useIcsEndpoint
        ? `${ICS_ENDPOINT}?${new URLSearchParams({ id, page: eventUrl }).toString()}`
        : icsDataUrl(buildIcs(ev, id, eventUrl));

    return `
        <div class="flex flex-wrap items-center gap-x-3 text-[13px]">
            <span class="inline-flex items-center gap-1 text-stone-600">${icon('calendar', 'w-4 h-4')}カレンダーに追加</span>
            <a href="${escapeHTML(googleUrl)}" target="_blank" rel="noopener noreferrer" class="${calLink}">Google</a>
            <a data-ics-btn href="${escapeHTML(icsHref)}" ${useIcsEndpoint ? '' : 'download="event.ics"'} class="${calLink}">iPhone</a>
        </div>`;
}

export function setupCalendarButtons(root, eventUrl) {
    root.querySelectorAll('[data-ics-btn]').forEach((icsBtn) => {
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
                     <div class="mt-3 p-2 bg-stone-100 border border-stone-200 rounded-md break-all select-all text-xs">${escapeHTML(eventUrl)}</div>`);
            }
            // 配信先が未設定だと iPhone では開けないので、Googleカレンダーを案内する
            else if (isIOS() && !ICS_ENDPOINT) {
                e.preventDefault();
                await showModal('alert', 'カレンダーに追加', 'iPhoneのカレンダーへの追加は準備中です。<br>お手数ですが「Googleカレンダー」をお使いください。');
            }
            // それ以外はリンク本来の動作（Safari: カレンダーに追加の画面 / PC: ファイルを保存）
        });
    });
}

// 「URLをコピー」ボタン（押すと「コピーしました」に変わる）
export function setupCopyButton(copyBtn, url, showManualCopy) {
    const label = copyBtn.querySelector('[data-label]') || copyBtn;
    copyBtn.addEventListener('click', async () => {
        const ok = await copyText(url);
        if (!ok) return showManualCopy(url);
        label.textContent = 'コピーしました';
        copyBtn.classList.add('border-[#7B2C3A]', 'text-[#7B2C3A]');
        setTimeout(() => {
            label.textContent = 'URLをコピー';
            copyBtn.classList.remove('border-[#7B2C3A]', 'text-[#7B2C3A]');
        }, 2000);
    });
}

// ==========================================
// ページ上部（3種類のページで共通）
// ==========================================
const ICON_PATHS = {
    time: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    place: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    map: '<path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4z"/><path d="M9 4v14M15 6v14"/>',
    shop: '<path d="M4 9.5 5.5 4h13L20 9.5"/><path d="M4 9.5c0 1.4 1.1 2.5 2.7 2.5s2.6-1.1 2.6-2.5c0 1.4 1.2 2.5 2.7 2.5s2.7-1.1 2.7-2.5c0 1.4 1 2.5 2.6 2.5S20 10.9 20 9.5"/><path d="M5.5 12v8h13v-8"/>',
    fee: '<path d="M7 4l5 7 5-7M12 11v9M8 13h8M8 16.5h8"/>',
    deadline: '<path d="M7 3.5h10M7 20.5h10M8 3.5c0 4 8 5 8 8.5s-8 4.5-8 8.5M16 3.5c0 4-8 5-8 8.5s8 4.5 8 8.5"/>',
    people: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.5" cy="9.5" r="2.3"/><path d="M15.5 14.2c2.4-.3 4.4 1.2 5 4.3"/>',
    calendar: '<rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
};
export const icon = (name, cls = 'w-5 h-5') =>
    `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

// 日めくりカレンダーのような日付（タイトルの横）。土曜は青、日曜は赤
function dateTileHTML(dateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const wColor = w === 0 ? 'text-[#B3261E]' : w === 6 ? 'text-[#2B5BA8]' : 'text-stone-600';
    return `
        <div class="shrink-0 w-[4.5rem] rounded-lg overflow-hidden border-2 border-[#7B2C3A] bg-white text-center shadow-[0_2px_0_#7B2C3A]" role="img" aria-label="${y}年${m}月${d}日（${WEEKDAYS[w]}）">
            <div class="bg-[#7B2C3A] text-white text-xs font-bold py-0.5 tracking-wider">${m}月</div>
            <div class="text-[2rem] font-bold leading-none pt-1.5 text-[#2B2523] tabular-nums">${d}</div>
            <div class="text-xs font-bold pb-1.5 pt-0.5 ${wColor}">${WEEKDAYS[w]}</div>
        </div>`;
}

// typeLabel: 出欠確認 / 日程調整 / 割り勘 ・ date: タイトル横の日付（無ければ出さない）
export function pageHeaderHTML({ typeLabel, title, date = '' }) {
    return `
        <div class="flex items-center justify-between gap-2 mb-3">
            <span class="inline-flex items-center text-xs font-bold text-[#7B2C3A] bg-[#FBF3F0] border border-[#E9CFC9] px-2 py-1 rounded-md">${escapeHTML(typeLabel)}</span>
            <button id="editEventBtn" type="button" class="inline-flex items-center gap-1 min-h-[40px] px-2.5 -mr-2 text-sm text-stone-600 hover:text-[#7B2C3A] rounded-md transition">${icon('edit', 'w-4 h-4')}編集</button>
        </div>
        <div class="flex items-start gap-3.5 pb-4 mb-4 border-b-2 border-[#7B2C3A]">
            ${dateTileHTML(date)}
            <h1 class="min-w-0 pt-0.5 text-[1.375rem] md:text-[1.75rem] font-bold leading-snug text-[#2B2523] break-words">${escapeHTML(title)}</h1>
        </div>`;
}
ICON_PATHS.edit = '<path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M14.5 7.5l2 2"/>';
ICON_PATHS.copy = '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>';

// アイコン付きの情報の一覧。rows: [{ icon, label, html, muted }]
export function infoListHTML(rows) {
    const list = rows.filter(Boolean);
    if (!list.length) return '';
    return `
        <dl class="grid gap-2.5 mb-5 text-[15px] leading-relaxed">
            ${list.map((r) => `
            <div class="flex items-start gap-3">
                <dt class="shrink-0 h-[1.6em] flex items-center text-[#7B2C3A]" title="${escapeHTML(r.label)}">${icon(r.icon)}<span class="sr-only">${escapeHTML(r.label)}</span></dt>
                <dd class="min-w-0 ${r.muted ? 'text-stone-500' : 'text-[#2B2523]'}">${r.html}</dd>
            </div>`).join('')}
        </dl>`;
}

// 共有ボタン（LINEで送る・URLをコピー）
export function shareBarHTML(lineUrl) {
    return `
        <div class="flex flex-wrap items-center gap-2">
            <a id="lineBtn" href="${escapeHTML(lineUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center h-9 px-3.5 rounded-full bg-[#06C755] hover:bg-[#05a948] text-white text-[13px] font-bold transition">LINEで送る</a>
            <button id="copyBtn" type="button" class="inline-flex items-center gap-1 h-9 px-3.5 rounded-full border border-stone-300 bg-white hover:border-[#7B2C3A] text-stone-700 text-[13px] font-bold transition">${icon('copy', 'w-4 h-4')}<span data-label>URLをコピー</span></button>
        </div>`;
}

// 説明・備考
export const descriptionHTML = (text) => (text
    ? `<div class="bg-[#F6F2EA] px-4 py-3.5 mb-5 text-[15px] text-[#3D3532] leading-[1.9] whitespace-pre-wrap break-words rounded-lg">${escapeHTML(text)}</div>`
    : '');

// 作成直後の案内（URL の created=1 を見て一度だけ出す）
export function consumeCreatedFlag() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('created') !== '1') return false;
    params.delete('created');
    const rest = params.toString();
    try { window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`); } catch (e) { /* 表示には影響しない */ }
    return true;
}

const CREATED_TEXT = {
    rsvp: ['出欠確認のページができました', '下の「LINEで送る」から、グループやトークに送ってください。URLを知っている人だけが開けます。'],
    schedule: ['日程調整のページができました', '下の「LINEで送る」から送って、候補日に〇△×を付けてもらいましょう。'],
    warikan: ['割り勘のページができました', '下の「LINEで送る」からメンバーに送ると、みんなで立て替えを記録できます。'],
};
export function createdNoticeHTML(kind) {
    const [title, text] = CREATED_TEXT[kind];
    return `
        <div class="mb-3 rounded-lg border border-[#06C755]/40 bg-[#EFFAF3] px-4 py-3" role="status">
            <p class="font-bold text-[#14532D]">${title}</p>
            <p class="text-sm text-[#2B2523] mt-1 leading-relaxed">${text}</p>
            <p class="text-xs text-stone-600 mt-1.5">管理用パスワードは、編集や削除のときに使います。忘れないようにメモしておいてください。</p>
        </div>`;
}
