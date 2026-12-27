// 管理者の確認と、イベントの完全削除（出欠確認・日程調整で共通）
import {
    doc, collection, getDoc, getDocs, updateDoc, writeBatch, deleteField, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { db, ensureSignedIn } from './firebase.js';
import { dropCache } from './live.js';
import { showModal } from './ui.js';
import { APP_ROOT } from './utils.js';

// イベントの下にある回答データの種類（名簿・日程調整の回答・割り勘の記録）
const CHILD_COLLECTIONS = ['rsvps', 'answers', 'expenses', 'payments'];

// 一括書き込みは500件までなので分割して削除
export async function deleteDocsInChunks(refs) {
    for (let i = 0; i < refs.length; i += 400) {
        const batch = writeBatch(db);
        refs.slice(i, i + 400).forEach((r) => batch.delete(r));
        await batch.commit();
    }
}

async function deleteChildren(id) {
    for (const name of CHILD_COLLECTIONS) {
        const snaps = await getDocs(collection(db, "events", id, name));
        await deleteDocsInChunks(snaps.docs.map((d) => d.ref));
    }
}

// イベントを回答データごと削除する（管理者、または期限切れのとき）
export async function deleteEventCompletely(id, uid = null) {
    await deleteChildren(id);
    const batch = writeBatch(db);
    batch.delete(doc(db, "events", id, "private", "admin"));
    batch.delete(doc(db, "events", id));
    if (uid) batch.delete(doc(db, "events", id, "admins", uid));
    await batch.commit();
}

// 期限切れイベントの削除（本来は毎日の自動削除で消えるが、残っていた場合の予備）
export async function deleteExpiredEvent(id) {
    try {
        await ensureSignedIn();
        await deleteEventCompletely(id);
    } catch (e) {
        // 権限がない（旧データ等）場合は、毎日の自動削除に任せる
        console.warn('期限切れイベントの削除をスキップしました', e);
    }
}

// この端末が管理者として登録済みか（イベント作成者、または以前パスワードを入力した端末）
export async function checkAdminDevice(id, uid) {
    try {
        return (await getDoc(doc(db, "events", id, "admins", uid))).exists();
    } catch (e) {
        return false;
    }
}

// 管理者の確認
// 正しいパスワードを付けて「管理者登録」を作れたら管理者（照合はサーバー側のルールで行う）
// 一度成功した端末は、次回からパスワード不要
// ready: 表示中の内容が最新だと確認できたら true になる Promise（古い内容のまま編集させないため）
export function createAdminGate({ id, eventData, expireAt, ready }) {
    const eventRef = doc(db, "events", id);
    let myAdminRef = null;
    let admin = false;

    // 管理者として登録済みかは、表示を待たせずに裏で調べておく
    let checking = null;
    const check = () => {
        checking = ensureSignedIn().then(async (user) => {
            myAdminRef = doc(db, "events", id, "admins", user.uid);
            admin = await checkAdminDevice(id, user.uid);
        });
        checking.catch(() => { checking = null; });
        return checking;
    };
    check();

    async function prepare() {
        try {
            await (checking || check());
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '通信エラーが発生しました。電波の良いところでもう一度お試しください。');
            return false;
        }
        return ready;
    }

    // パスワードを照合する（照合はサーバー側のルールで行う）
    // まだ管理者でない端末：管理者登録を作る ／ 管理者の端末：登録をパスワード付きで更新する
    // 戻り値: true=正しい / false=違う・失敗（メッセージ表示済み）
    async function verifyPin(pin) {
        if (!/^[0-9]{4}$/.test(pin)) {
            await showModal('alert', 'エラー', 'パスワードが違います。');
            return false;
        }

        const isLegacy = typeof eventData.pin === 'string';
        if (isLegacy && pin !== eventData.pin) {
            await showModal('alert', 'エラー', 'パスワードが違います。');
            return false;
        }

        try {
            if (admin) {
                await updateDoc(myAdminRef, { pin, createdAt: serverTimestamp() });
                return true;
            }
            const batch = writeBatch(db);
            if (isLegacy) {
                // 旧形式（イベント本体にパスワードがある）のデータを新形式に移す
                batch.set(doc(db, "events", id, "private", "admin"), { pin });
                batch.update(eventRef, { pin: deleteField(), expireAt, updatedAt: serverTimestamp() });
            }
            batch.set(myAdminRef, { pin, createdAt: serverTimestamp() });
            await batch.commit();
            if (isLegacy) delete eventData.pin;
            admin = true;
            return true;
        } catch (e) {
            console.error(e);
            const msg = e && e.code === 'permission-denied' ? 'パスワードが違います。' : '通信エラーが発生しました。';
            await showModal('alert', 'エラー', msg);
            return false;
        }
    }

    // 管理者でなければパスワードを聞く（一度成功した端末は、次回から聞かない）
    async function ensureAdmin(title) {
        if (!(await prepare())) return false;
        if (admin) return true;
        const pin = await showModal('prompt', title, '管理用パスワード(4桁)を入力してください。');
        if (pin === null) return false;
        return verifyPin(pin);
    }

    // 管理者の端末でも、必ずパスワードを聞く（削除など取り消せない操作用）
    async function requirePin(title, message) {
        if (!(await prepare())) return false;
        const pin = await showModal('prompt', title, message);
        if (pin === null) return false;
        return verifyPin(pin);
    }

    return { ensureAdmin, requirePin };
}

// 「このイベントを完全に削除する」ボタンの処理
// 取り消せない操作なので、管理者の端末でも毎回パスワードを入力してもらう
export function setupDeleteButton(button, { id, requirePin }) {
    button.addEventListener('click', async () => {
        const ok = await requirePin('イベント削除',
            '本当に回答データも含めて完全に削除しますか？<br><span class="text-xs text-stone-500">（この操作は取り消せません）</span><br><br>削除する場合は、管理用パスワード(4桁)を入力してください。');
        if (!ok) return;
        try {
            const user = await ensureSignedIn();
            await deleteEventCompletely(id, user.uid);
            dropCache(id);
            await showModal('alert', '完了', 'イベントと回答データを完全に削除しました。<br>トップ画面に戻ります。');
            window.location.assign(APP_ROOT);
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '削除に失敗しました。');
        }
    });
}
