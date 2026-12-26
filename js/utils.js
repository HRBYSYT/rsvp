// 画面に依存しない共通の処理

// アプリの入口（トップ）
export const APP_ROOT = '/';

// イベントのページのパス。種類ごとに分けるのは、LINE などのサムネイル（OGP）が
// URL のページのものになるため（全部トップにすると、割り勘でも出欠確認のサムネイルになる）
export function eventPath(type, id) {
    const base = { schedule: '/schedule/', warikan: '/warikan/' }[type] || APP_ROOT;
    return `${base}?id=${encodeURIComponent(id)}`;
}

export const DAY_MS = 24 * 60 * 60 * 1000;
// 予定日（日にち未定の場合は作成・最終編集日）から何日後に自動削除するか
export const RETENTION_DAYS = 60;

export function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>'"]/g, (ch) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[ch]));
}

// 自動入力（オートフィル）を防ぐためのランダムな name 属性
export const randomName = () => `field_${Math.random().toString(36).substring(2, 8)}`;

// お店のURLを整形・検証（http/httpsのみ許可。スキーム省略時はhttps://を補完）
// 戻り値: 空文字=未入力 / null=不正なURL / 文字列=正規化済みURL
export function normalizeShopUrl(raw) {
    const str = (raw || '').trim();
    if (!str) return '';
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(str) ? str : `https://${str}`;
    try {
        const u = new URL(withScheme);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
        if (!u.hostname.includes('.')) return null;
        return u.href;
    } catch (e) {
        return null;
    }
}

// "2026-12-24" と "19:00" から日本時間の Date を作る
export function jstDate(dateStr, time = '00:00') {
    return new Date(`${dateStr}T${time}:00+09:00`);
}

// "2026-12-24" → "2026年12月24日"
export function formatDateDisplay(dateStr) {
    if (!dateStr) return '未定';
    const [y, m, d] = dateStr.split('-');
    return `${y}年${parseInt(m, 10)}月${parseInt(d, 10)}日`;
}

// Date → "2026年12月24日"（日本時間）
export function formatDateJa(date) {
    return new Intl.DateTimeFormat('ja-JP', {
        timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric'
    }).format(date);
}

// 今日の日付（日本時間）を "YYYY-MM-DD" で
export function todayJst() {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
}

// 自動削除日時：予定日の60日後（日にち未定なら基準日時の60日後）
export function computeExpireAt(dateStr, base = new Date()) {
    if (dateStr) return new Date(jstDate(dateStr).getTime() + RETENTION_DAYS * DAY_MS);
    return new Date(base.getTime() + RETENTION_DAYS * DAY_MS);
}

// 保存済みデータから自動削除日時を求める（旧データは expireAt が無いので補完する）
export function getExpireAt(eventData) {
    if (eventData.expireAt && typeof eventData.expireAt.toDate === 'function') return eventData.expireAt.toDate();
    const created = eventData.createdAt && typeof eventData.createdAt.toDate === 'function'
        ? eventData.createdAt.toDate() : new Date();
    return computeExpireAt(eventData.date, created);
}

// 回答締切日時：指定日の 23:59:59（日本時間）。空なら無期限(null)
export function computeDeadlineAt(deadlineStr) {
    if (!deadlineStr) return null;
    return new Date(jstDate(deadlineStr, '23:59').getTime() + 59 * 1000);
}

export function isDeadlinePassed(eventData, now = new Date()) {
    const d = eventData.deadlineAt;
    if (!d || typeof d.toDate !== 'function') return false;
    return now >= d.toDate();
}

export function generateTimeOptions(defaultTime, minTime = null) {
    let options = `<option value="">未選択</option>`;
    for (let h = 0; h < 24; h++) {
        for (let m = 0; m < 60; m += 30) {
            const time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
            if (minTime && time <= minTime) continue;
            const selected = time === defaultTime ? 'selected' : '';
            options += `<option value="${time}" ${selected}>${time}</option>`;
        }
    }
    return options;
}

// 出欠の値を 4種類（- 〇 △ ×）のどれかにそろえる。空や想定外の値でも落ちない
export function normalizeStatus(status) {
    const s = String(status ?? '');
    if (s.includes('〇')) return '〇';
    if (s.includes('△')) return '△';
    if (s.includes('×')) return '×';
    return '-';
}

export function normalizeGender(gender) {
    return gender === '男' || gender === '女' ? gender : 'その他';
}

// 金額入力欄：数字以外を除いて3桁区切りにする
export function formatFeeInput(value) {
    const v = String(value || '').replace(/[^0-9]/g, '');
    return v ? Number(v).toLocaleString() : '';
}

// 短いランダムなID（日程の候補などに使う）
export const randomId = () => Math.random().toString(36).substring(2, 10);

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

// "2026-12-24" → "木"
export function weekdayJa(dateStr) {
    return WEEKDAYS[new Date(`${dateStr}T00:00:00Z`).getUTCDay()];
}

// 日程の候補 { date, startTime } → 短い表記 "12/24(木) 19:00〜" / 長い表記 "2026年12月24日(木) 19:00〜"
export function formatCandidate(c, { long = false } = {}) {
    if (!c || !c.date) return '';
    const [y, m, d] = c.date.split('-');
    const day = long
        ? `${y}年${parseInt(m, 10)}月${parseInt(d, 10)}日(${weekdayJa(c.date)})`
        : `${parseInt(m, 10)}/${parseInt(d, 10)}(${weekdayJa(c.date)})`;
    return c.startTime ? `${day} ${c.startTime}〜` : day;
}

// "3,000円" → 3000（金額が無ければ 0）
export function parseFeeAmount(fee) {
    const n = parseInt(String(fee || '').replace(/[^0-9]/g, ''), 10);
    return Number.isFinite(n) ? n : 0;
}

// "2026-12-24" → "2026年12月24日(木)"
export function formatDateWithWeekday(dateStr) {
    return dateStr ? `${formatDateDisplay(dateStr)}(${weekdayJa(dateStr)})` : '';
}
