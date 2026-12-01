// イベントページの共通部品（カレンダーに追加・URLコピー）
import { escapeHTML } from './utils.js';
import { showModal, copyText, svgCalendar } from './ui.js';
import { ICS_ENDPOINT } from './config.js';
import {
    googleCalendarUrl, buildIcs, icsDataUrl, isIOS, isIOSNonSafari, isLineInAppBrowser, withOpenExternalBrowser,
} from './share.js';

export const btnSm = "px-2 py-1 text-[10px] md:text-xs font-bold transition rounded-sm border whitespace-nowrap shadow-sm";

// ev: { name, date, startTime, endTime, location, ... }。日にち未定なら空文字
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
        <div class="font-bold text-stone-500 mb-1.5">${svgCalendar}カレンダーに追加</div>
        <div class="flex flex-wrap items-center gap-2">
            <a href="${escapeHTML(googleUrl)}" target="_blank" rel="noopener noreferrer" class="${btnSm} bg-white text-stone-700 border-stone-300 hover:bg-stone-100">Googleカレンダー</a>
            <a data-ics-btn href="${escapeHTML(icsHref)}" ${useIcsEndpoint ? '' : 'download="event.ics"'} class="${btnSm} bg-white text-stone-700 border-stone-300 hover:bg-stone-100">iPhone</a>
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
                     <div class="mt-3 p-2 bg-stone-100 border border-stone-200 rounded-sm break-all select-all text-xs">${escapeHTML(eventUrl)}</div>`);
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

// 「URLをコピー」ボタン
export function setupCopyButton(copyBtn, url, showManualCopy) {
    copyBtn.addEventListener('click', async () => {
        const ok = await copyText(url);
        if (!ok) return showManualCopy(url);
        copyBtn.textContent = "コピー済";
        copyBtn.classList.add("bg-[#7B2C3A]", "text-white", "border-[#7B2C3A]");
        copyBtn.classList.remove("bg-stone-200", "text-stone-700", "border-stone-300");
        setTimeout(() => {
            copyBtn.textContent = "URLをコピー";
            copyBtn.classList.remove("bg-[#7B2C3A]", "text-white", "border-[#7B2C3A]");
            copyBtn.classList.add("bg-stone-200", "text-stone-700", "border-stone-300");
        }, 2000);
    });
}
