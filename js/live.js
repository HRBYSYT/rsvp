// データの受信と、端末内の控え（前回見た内容）
//
// 開くたびに通信を待たせないように、前回の内容をブラウザ（localStorage）に控えておき、
// まずそれを表示してから、届いた最新の内容に差し替える。
// 控えは表示を早くするためだけのもの。変更や精算など「今の内容」が前提の操作は、
// whenSynced() で最新の内容が届くのを待ってから行う。
import { collection, onSnapshot } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { db } from './firebase.js';
import { DAY_MS, RETENTION_DAYS } from './utils.js';

const PREFIX = 'rsvp-cache-';
const SYNC_TIMEOUT_MS = 8000;

// ------------------------------------------
// 控えの形：日時は { $ts: ミリ秒 } にして保存する（キーの順番もそろえて、比べられるようにする）
// ------------------------------------------
export const timestampLike = (ms) => ({ toMillis: () => ms, toDate: () => new Date(ms) });

function encode(v) {
    if (v === null || typeof v !== 'object') return v;
    if (typeof v.toMillis === 'function') return { $ts: v.toMillis() };
    if (Array.isArray(v)) return v.map(encode);
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, encode(v[k])]));
}

function decode(v) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(decode);
    if (typeof v.$ts === 'number') return timestampLike(v.$ts);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
}

export const sameData = (a, b) => JSON.stringify(encode(a)) === JSON.stringify(encode(b));

function load(id) {
    try { return JSON.parse(localStorage.getItem(PREFIX + id)) || {}; } catch (e) { return {}; }
}
function save(id, part) {
    try {
        const all = load(id);
        localStorage.setItem(PREFIX + id, JSON.stringify({
            ...all, ...part, lists: { ...all.lists, ...part.lists }, savedAt: Date.now(),
        }));
    } catch (e) { /* 保存できなくても、次回の表示が少し遅くなるだけ */ }
}

export function readEvent(id) {
    const { event } = load(id);
    return event ? decode(event) : null;
}
export function writeEvent(id, data) {
    if ('pin' in data) return; // 旧形式（パスワード入り）は控えない
    save(id, { event: encode(data) });
}
export function dropCache(id) {
    try { localStorage.removeItem(PREFIX + id); } catch (e) { /* 何もしない */ }
}

// 今の画面を控える（次に開いたとき、プログラムの到着を待たずに出す。使うのは src/page.html）
// 入力中・幹事の操作中・まだ届いていない部分があるときは控えない
let screenTimer = null;
function keepScreen(id) {
    clearTimeout(screenTimer);
    screenTimer = setTimeout(() => {
        const app = document.getElementById('app');
        if (isBusy(app) || app.querySelector('.skeleton, .paid-checkbox, [data-decide]') || !load(id).event) return;
        const copy = app.cloneNode(true);
        copy.querySelectorAll('[role="status"]').forEach((el) => el.remove()); // 作成直後の案内など、一度だけのもの
        save(id, { screen: { html: copy.innerHTML, appClass: app.className, wrapClass: document.getElementById('pageWrap').className } });
    }, 300);
}

// 入力中・確認中か
export const isBusy = (appDiv) => !document.getElementById('customModal').classList.contains('hidden')
    || [...appDiv.querySelectorAll('form')].some((f) => f.id !== 'rsvpListForm' && f.innerHTML.trim() && !f.classList.contains('hidden'));

// 期限の過ぎたイベントの控えを片付ける
export function pruneCaches() {
    try {
        Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => {
            const { event, savedAt = 0 } = load(k.slice(PREFIX.length));
            const expireMs = event?.expireAt?.$ts ?? savedAt + RETENTION_DAYS * DAY_MS;
            if (expireMs <= Date.now()) localStorage.removeItem(k);
        });
    } catch (e) { /* 何もしない */ }
}

// 自分で保存した直後の再読み込み（古い控えを一瞬見せないように、控えを消してから）
export function reloadFresh(id) {
    dropCache(id);
    window.location.reload();
}

// ------------------------------------------
// 表示中のページの受信とタイマー（表示を作り直すときに stopLive で全部止める）
// ------------------------------------------
let cleanups = [];
export function stopLive() {
    cleanups.forEach((fn) => fn());
    cleanups = [];
    clearTimeout(screenTimer);
}
export function liveTimeout(fn, ms) {
    const t = setTimeout(fn, ms);
    cleanups.push(() => clearTimeout(t));
}

// イベントの下の一覧（名簿・回答・立て替えなど）を受信し続ける
// onData(一覧): 控えがあればすぐに1回、その後は届くたびに呼ばれる
export function liveList(id, name, onData, onError) {
    let shown = null;
    let synced = false;
    let resolveSync;
    const syncPromise = new Promise((resolve) => { resolveSync = resolve; });

    cleanups.push(onSnapshot(collection(db, "events", id, name), { includeMetadataChanges: true }, (snap) => {
        if (!synced) {
            // サーバーに確認できるまでの内容（つながらないときの「0件」など）は使わない
            if (snap.metadata.fromCache) {
                if (!shown && snap.empty) onError(new Error('offline'));
                return;
            }
        } else if (snap.docChanges().length === 0) {
            return;
        }
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        save(id, { lists: { [name]: encode(list) } });
        const changed = !shown || !sameData(shown, list);
        shown = list;
        synced = true;
        if (changed) onData([...list]);
        resolveSync(true);
        keepScreen(id);
    }, (err) => {
        console.error(err);
        onError(err);
    }));

    const cached = load(id).lists?.[name];
    if (cached) {
        shown = decode(cached);
        onData([...shown]);
    }

    return {
        // 最新の内容が届いたら true。しばらく待っても届かなければ false
        whenSynced: () => (synced ? Promise.resolve(true) : Promise.race([
            syncPromise, new Promise((resolve) => setTimeout(() => resolve(false), SYNC_TIMEOUT_MS)),
        ])),
    };
}

// ------------------------------------------
// イベント本体の取得
// ページの HTML（src/page.html）が、プログラムの読み込みと同時に取りに行っている（window.eventPrefetch）
// ------------------------------------------
function fromRest(v) {
    if ('nullValue' in v) return null;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('timestampValue' in v) return timestampLike(Date.parse(v.timestampValue));
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromRest);
    if ('mapValue' in v) return fieldsFromRest(v.mapValue.fields);
    return Object.values(v)[0]; // 文字列・真偽値・小数
}
const fieldsFromRest = (fields = {}) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, fromRest(v)]));

// 戻り値: イベントのデータ / 存在しなければ null / 取得できていなければ undefined
export async function readPrefetched() {
    const res = await window.eventPrefetch;
    if (!res) return undefined;
    if (res.status === 404) return null;
    return res.status === 200 ? fieldsFromRest(res.body.fields) : undefined;
}
