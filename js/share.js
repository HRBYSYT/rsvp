// LINE共有・カレンダー追加
import { jstDate, DAY_MS } from './utils.js';

// LINEアプリ内のブラウザで開かれているか
export const isLineInAppBrowser = () => /\bLine\//i.test(navigator.userAgent);

export const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// LINEで開いたときに、LINE内ではなく Safari / Chrome で開くようにするURL
// （LINEの公式機能: URLに openExternalBrowser=1 を付ける）
export function withOpenExternalBrowser(url) {
    const u = new URL(url);
    u.searchParams.set('openExternalBrowser', '1');
    return u.href;
}

export function lineShareUrl(eventName, eventUrl) {
    const text = `${eventName}\n出欠の入力はこちらから\n${withOpenExternalBrowser(eventUrl)}`;
    return `https://line.me/R/share?text=${encodeURIComponent(text)}`;
}

// ------------------------------------------
// カレンダー用の日時
// ------------------------------------------
const toUtcStamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // 20261224T100000Z
const toYmd = (dateStr) => dateStr.replace(/-/g, '');
function nextDayYmd(dateStr) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10).replace(/-/g, '');
}

// 日にち未定なら null。開始時間が無ければ終日予定。終了時間が無ければ開始の2時間後
export function getEventTimes(ev) {
    if (!ev.date) return null;
    if (!ev.startTime) {
        return { allDay: true, start: toYmd(ev.date), end: nextDayYmd(ev.date) };
    }
    const start = jstDate(ev.date, ev.startTime);
    let end = ev.endTime ? jstDate(ev.date, ev.endTime) : new Date(start.getTime() + 2 * 60 * 60 * 1000);
    if (end <= start) end = new Date(end.getTime() + DAY_MS); // 日付をまたぐ場合
    return { allDay: false, start: toUtcStamp(start), end: toUtcStamp(end) };
}

function calendarDetails(ev, eventUrl) {
    const lines = [];
    if (ev.fee) lines.push(`参加費: ${ev.fee}`);
    if (ev.shopUrl) lines.push(`お店: ${ev.shopUrl}`);
    lines.push(`出欠ページ: ${eventUrl}`);
    if (ev.description) lines.push('', ev.description.slice(0, 1000));
    return lines.join('\n');
}

const calendarLocation = (ev) => [ev.location, ev.address].filter(Boolean).join(' ');

export function googleCalendarUrl(ev, eventUrl) {
    const t = getEventTimes(ev);
    if (!t) return null;
    const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: ev.name || '',
        dates: `${t.start}/${t.end}`,
        details: calendarDetails(ev, eventUrl),
        location: calendarLocation(ev),
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

// ------------------------------------------
// iPhone / Mac 標準カレンダー用（.ics ファイル）
// ------------------------------------------
function icsEscape(str) {
    return String(str || '')
        .replace(/\\/g, '\\\\')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .replace(/\r?\n/g, '\\n');
}

// 1行75バイトまでのルールに合わせて折り返す（日本語の途中で切らない）
function foldLine(line) {
    const enc = new TextEncoder();
    const out = [];
    let current = '';
    let bytes = 0;
    let limit = 75;
    for (const ch of line) {
        const b = enc.encode(ch).length;
        if (bytes + b > limit) {
            out.push(current);
            current = ' ';
            bytes = 1;
            limit = 75;
        }
        current += ch;
        bytes += b;
    }
    out.push(current);
    return out.join('\r\n');
}

export function buildIcs(ev, eventId, eventUrl) {
    const t = getEventTimes(ev);
    if (!t) return null;
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//rsvp//JA',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        `UID:${eventId}@rsvp`,
        `DTSTAMP:${toUtcStamp(new Date())}`,
        t.allDay ? `DTSTART;VALUE=DATE:${t.start}` : `DTSTART:${t.start}`,
        t.allDay ? `DTEND;VALUE=DATE:${t.end}` : `DTEND:${t.end}`,
        `SUMMARY:${icsEscape(ev.name)}`,
    ];
    const loc = calendarLocation(ev);
    if (loc) lines.push(`LOCATION:${icsEscape(loc)}`);
    lines.push(`DESCRIPTION:${icsEscape(calendarDetails(ev, eventUrl))}`);
    lines.push(`URL:${eventUrl}`);
    lines.push('END:VEVENT', 'END:VCALENDAR');
    return lines.map(foldLine).join('\r\n') + '\r\n';
}

// iPhone: Safari で開くと「カレンダーに追加」画面が出る
// それ以外（Mac・Android・PC）: .ics ファイルをダウンロード → 開くとカレンダーに追加できる
export function openIcs(ics, filename) {
    if (isIOS()) {
        window.location.href = `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
        return;
    }
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}
