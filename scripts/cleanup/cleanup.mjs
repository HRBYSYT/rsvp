// 期限切れイベントの自動削除（GitHub Actions から毎日実行される）
//
// - expireAt（予定日から60日後）を過ぎたイベントを、名簿などのサブコレクションごと削除する
// - 旧形式のデータ（イベント本体にパスワードがある／expireAt が無い）を新形式に移す
// - イベント本体が消えて名簿だけ残っているデータも削除する
//
// 必要な環境変数:
//   FIREBASE_SERVICE_ACCOUNT … サービスアカウントの JSON（GitHub の Secrets に登録）
//   DRY_RUN=1                … 実際には削除せず、対象を表示するだけ
//   FIRESTORE_EMULATOR_HOST  … エミュレーターでテストするとき
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';

const RETENTION_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const DRY_RUN = process.env.DRY_RUN === '1';

function init() {
    if (process.env.FIRESTORE_EMULATOR_HOST) {
        initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-rsvp' });
    } else {
        const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
        if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT が設定されていません（GitHub の Secrets を確認してください）');
        initializeApp({ credential: cert(JSON.parse(raw)) });
    }
    return getFirestore();
}

// "2026-12-24" の日本時間 0:00
const jstDate = (dateStr) => new Date(`${dateStr}T00:00:00+09:00`);

function computeExpireAt(data) {
    if (data.expireAt instanceof Timestamp) return data.expireAt.toDate();
    if (typeof data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
        return new Date(jstDate(data.date).getTime() + RETENTION_DAYS * DAY_MS);
    }
    const base = data.createdAt instanceof Timestamp ? data.createdAt.toDate() : new Date();
    return new Date(base.getTime() + RETENTION_DAYS * DAY_MS);
}

async function main() {
    const db = init();
    const now = new Date();
    const stats = { checked: 0, deleted: 0, migrated: 0, orphans: 0 };

    const snapshot = await db.collection('events').get();
    const existingIds = new Set();

    for (const docSnap of snapshot.docs) {
        stats.checked++;
        existingIds.add(docSnap.id);
        const data = docSnap.data();
        const expireAt = computeExpireAt(data);

        if (expireAt <= now) {
            console.log(`削除: ${docSnap.id}（期限 ${expireAt.toISOString()}）`);
            if (!DRY_RUN) await db.recursiveDelete(docSnap.ref);
            stats.deleted++;
            continue;
        }

        // 旧形式の移行
        const needsPinMove = typeof data.pin === 'string';
        const needsExpire = !(data.expireAt instanceof Timestamp);
        if (needsPinMove || needsExpire) {
            console.log(`移行: ${docSnap.id}${needsPinMove ? '（パスワードを非公開の場所へ移動）' : ''}${needsExpire ? '（自動削除日を設定）' : ''}`);
            if (!DRY_RUN) {
                const batch = db.batch();
                if (needsPinMove) {
                    const privateRef = docSnap.ref.collection('private').doc('admin');
                    const privateSnap = await privateRef.get();
                    if (!privateSnap.exists) batch.set(privateRef, { pin: data.pin });
                }
                batch.update(docSnap.ref, {
                    ...(needsPinMove ? { pin: FieldValue.delete() } : {}),
                    ...(needsExpire ? { expireAt: Timestamp.fromDate(expireAt) } : {}),
                });
                await batch.commit();
            }
            stats.migrated++;
        }
    }

    // イベント本体が無いのに名簿などが残っているもの
    const allRefs = await db.collection('events').listDocuments();
    for (const ref of allRefs) {
        if (existingIds.has(ref.id)) continue;
        console.log(`残骸の削除: ${ref.id}`);
        if (!DRY_RUN) await db.recursiveDelete(ref);
        stats.orphans++;
    }

    console.log(`${DRY_RUN ? '[DRY RUN] ' : ''}確認 ${stats.checked}件 / 削除 ${stats.deleted}件 / 移行 ${stats.migrated}件 / 残骸削除 ${stats.orphans}件`);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
