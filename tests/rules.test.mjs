// Firestore セキュリティルールのテスト
// 実行: npm run test:rules （Firestore エミュレーターが自動で起動します。Java が必要です）
import { readFileSync } from 'node:fs';
import { test, before, after, beforeEach } from 'node:test';
import {
    initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing';
import {
    doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, collection, getDocs,
    deleteField, serverTimestamp, Timestamp,
} from 'firebase/firestore';

const DAY = 86400000;
let env;

before(async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-rsvp',
        firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
    });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

const future = (days = 60) => Timestamp.fromMillis(Date.now() + days * DAY);
const past = (days = 1) => Timestamp.fromMillis(Date.now() - days * DAY);

function baseEvent(uid, extra = {}) {
    return {
        name: 'テスト飲み会', date: '2026-12-24', startTime: '19:00', endTime: '21:00',
        fee: '5,000円', location: '居酒屋', address: '東京都', shopUrl: 'https://example.com/',
        description: '', categories: [], deadline: '', deadlineAt: null,
        expireAt: future(), ownerUid: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        ...extra,
    };
}

// アプリと同じ手順でイベントを作成する
async function createEvent(db, uid, id = 'ev1', pin = '1234', extra = {}) {
    const batch = writeBatch(db);
    batch.set(doc(db, 'events', id), baseEvent(uid, extra));
    batch.set(doc(db, 'events', id, 'private', 'admin'), { pin });
    batch.set(doc(db, 'events', id, 'admins', uid), { pin, createdAt: serverTimestamp() });
    return batch.commit();
}

// ルールを無視してデータを置く（旧データの再現など）
async function seed(fn) {
    await env.withSecurityRulesDisabled(async (ctx) => fn(ctx.firestore()));
}

test('イベント作成：パスワード・管理者登録と一括なら成功', async () => {
    const db = env.authenticatedContext('alice').firestore();
    await assertSucceeds(createEvent(db, 'alice'));
});

test('イベント作成：ログインしていないと失敗', async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(createEvent(db, 'alice'));
});

test('イベント作成：本体にパスワードを入れると失敗', async () => {
    const db = env.authenticatedContext('alice').firestore();
    await assertFails(createEvent(db, 'alice', 'ev1', '1234', { pin: '1234' }));
});

test('イベント作成：パスワードなしの単独作成は失敗', async () => {
    const db = env.authenticatedContext('alice').firestore();
    await assertFails(setDoc(doc(db, 'events', 'ev1'), baseEvent('alice')));
});

test('パスワードは誰も読めない（作成者でも）', async () => {
    await createEvent(env.authenticatedContext('alice').firestore(), 'alice');
    await assertFails(getDoc(doc(env.authenticatedContext('alice').firestore(), 'events', 'ev1', 'private', 'admin')));
    await assertFails(getDoc(doc(env.authenticatedContext('bob').firestore(), 'events', 'ev1', 'private', 'admin')));
});

test('他人の管理者登録（パスワード入り）は読めない', async () => {
    await createEvent(env.authenticatedContext('alice').firestore(), 'alice');
    const bob = env.authenticatedContext('bob').firestore();
    await assertFails(getDoc(doc(bob, 'events', 'ev1', 'admins', 'alice')));
    await assertFails(getDocs(collection(bob, 'events', 'ev1', 'admins')));
    await assertSucceeds(getDoc(doc(bob, 'events', 'ev1', 'admins', 'bob')));
});

test('イベント本体は誰でも見られるが、一覧取得はできない', async () => {
    await createEvent(env.authenticatedContext('alice').firestore(), 'alice');
    const anon = env.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(anon, 'events', 'ev1')));
    await assertFails(getDocs(collection(anon, 'events')));
});

test('管理者登録：正しいパスワードなら成功、間違いなら失敗', async () => {
    await createEvent(env.authenticatedContext('alice').firestore(), 'alice');
    const bob = env.authenticatedContext('bob').firestore();
    await assertFails(setDoc(doc(bob, 'events', 'ev1', 'admins', 'bob'), { pin: '0000', createdAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(bob, 'events', 'ev1', 'admins', 'bob'), { pin: '1234', createdAt: serverTimestamp() }));
});

test('管理者登録：他人のuidでは作れない', async () => {
    await createEvent(env.authenticatedContext('alice').firestore(), 'alice');
    const bob = env.authenticatedContext('bob').firestore();
    await assertFails(setDoc(doc(bob, 'events', 'ev1', 'admins', 'carol'), { pin: '1234', createdAt: serverTimestamp() }));
});

test('イベント編集：管理者のみ', async () => {
    await createEvent(env.authenticatedContext('alice').firestore(), 'alice');
    const alice = env.authenticatedContext('alice').firestore();
    const bob = env.authenticatedContext('bob').firestore();
    await assertFails(updateDoc(doc(bob, 'events', 'ev1'), { name: '乗っ取り' }));
    await assertSucceeds(updateDoc(doc(alice, 'events', 'ev1'), { name: '変更後' }));
    await assertFails(updateDoc(doc(alice, 'events', 'ev1'), { ownerUid: 'bob' }));
    await assertFails(updateDoc(doc(alice, 'events', 'ev1'), { pin: '9999' }));
});

test('イベント削除：管理者のみ（一括で名簿・パスワード・管理者登録も削除）', async () => {
    const alice = env.authenticatedContext('alice').firestore();
    await createEvent(alice, 'alice');
    await setDoc(doc(alice, 'events', 'ev1', 'rsvps', 'r1'), { lastName: '山田', status: '〇' });
    const bob = env.authenticatedContext('bob').firestore();
    await assertFails(deleteDoc(doc(bob, 'events', 'ev1')));
    await assertFails(deleteDoc(doc(bob, 'events', 'ev1', 'rsvps', 'r1')));

    await assertSucceeds(deleteDoc(doc(alice, 'events', 'ev1', 'rsvps', 'r1')));
    const batch = writeBatch(alice);
    batch.delete(doc(alice, 'events', 'ev1', 'private', 'admin'));
    batch.delete(doc(alice, 'events', 'ev1'));
    batch.delete(doc(alice, 'events', 'ev1', 'admins', 'alice'));
    await assertSucceeds(batch.commit());
});

test('名簿：締切前は誰でも追加・変更できる', async () => {
    await createEvent(env.authenticatedContext('alice').firestore(), 'alice');
    const bob = env.authenticatedContext('bob').firestore();
    await assertSucceeds(setDoc(doc(bob, 'events', 'ev1', 'rsvps', 'r1'), { lastName: '山田', status: '-', order: 0 }));
    await assertSucceeds(updateDoc(doc(bob, 'events', 'ev1', 'rsvps', 'r1'), { status: '〇', comment: '遅れます' }));
});

test('名簿：締切後は一般の人は変更できず、管理者はできる', async () => {
    const alice = env.authenticatedContext('alice').firestore();
    await createEvent(alice, 'alice', 'ev1', '1234', { deadline: '2020-01-01', deadlineAt: past() });
    await seed((db) => setDoc(doc(db, 'events', 'ev1', 'rsvps', 'r1'), { lastName: '山田', status: '-' }));
    const bob = env.authenticatedContext('bob').firestore();
    await assertFails(setDoc(doc(bob, 'events', 'ev1', 'rsvps', 'r2'), { lastName: '佐藤', status: '〇' }));
    await assertFails(updateDoc(doc(bob, 'events', 'ev1', 'rsvps', 'r1'), { status: '〇' }));
    await assertSucceeds(updateDoc(doc(alice, 'events', 'ev1', 'rsvps', 'r1'), { status: '〇' }));
});

test('名簿：存在しないイベントには追加できない', async () => {
    const bob = env.authenticatedContext('bob').firestore();
    await assertFails(setDoc(doc(bob, 'events', 'nope', 'rsvps', 'r1'), { lastName: '山田' }));
});

test('期限切れイベントは誰でも削除できる（期限前はできない）', async () => {
    await createEvent(env.authenticatedContext('alice').firestore(), 'alice', 'ok');
    await createEvent(env.authenticatedContext('alice').firestore(), 'alice', 'old');
    await seed(async (db) => {
        await updateDoc(doc(db, 'events', 'old'), { expireAt: past() });
        await setDoc(doc(db, 'events', 'old', 'rsvps', 'r1'), { lastName: '山田' });
        await setDoc(doc(db, 'events', 'ok', 'rsvps', 'r1'), { lastName: '山田' });
    });
    const bob = env.authenticatedContext('bob').firestore();
    await assertFails(deleteDoc(doc(bob, 'events', 'ok', 'rsvps', 'r1')));
    await assertFails(deleteDoc(doc(bob, 'events', 'ok')));
    await assertSucceeds(deleteDoc(doc(bob, 'events', 'old', 'rsvps', 'r1')));
    await assertSucceeds(deleteDoc(doc(bob, 'events', 'old', 'private', 'admin')));
    await assertSucceeds(deleteDoc(doc(bob, 'events', 'old')));
});

test('旧データの移行：本体のパスワードを private に移して本体から消せる', async () => {
    await seed((db) => setDoc(doc(db, 'events', 'legacy'), {
        name: '旧イベント', date: '2026-12-24', pin: '5678', categories: [], createdAt: Timestamp.now(),
    }));
    const bob = env.authenticatedContext('bob').firestore();
    const migrate = (pin) => {
        const batch = writeBatch(bob);
        batch.set(doc(bob, 'events', 'legacy', 'private', 'admin'), { pin });
        batch.set(doc(bob, 'events', 'legacy', 'admins', 'bob'), { pin, createdAt: serverTimestamp() });
        batch.update(doc(bob, 'events', 'legacy'), { pin: deleteField(), expireAt: future(), updatedAt: serverTimestamp() });
        return batch.commit();
    };
    await assertFails(migrate('0000'));
    await assertSucceeds(migrate('5678'));
    const snap = await getDoc(doc(bob, 'events', 'legacy'));
    if ('pin' in snap.data()) throw new Error('pin が残っている');
});

test('パスワードの上書き・後からの作成はできない', async () => {
    await createEvent(env.authenticatedContext('alice').firestore(), 'alice');
    const alice = env.authenticatedContext('alice').firestore();
    await assertFails(setDoc(doc(alice, 'events', 'ev1', 'private', 'admin'), { pin: '0000' }));
});

// ===== 集金チェック =====

test('集金：一般の人は集金済みにできず、管理者はできる', async () => {
    const alice = env.authenticatedContext('alice').firestore();
    await createEvent(alice, 'alice');
    const bob = env.authenticatedContext('bob').firestore();
    await assertFails(setDoc(doc(bob, 'events', 'ev1', 'rsvps', 'r0'), { lastName: '佐藤', status: '〇', paid: true }));
    await assertSucceeds(setDoc(doc(bob, 'events', 'ev1', 'rsvps', 'r1'), { lastName: '山田', status: '〇' }));
    await assertFails(updateDoc(doc(bob, 'events', 'ev1', 'rsvps', 'r1'), { paid: true }));
    await assertSucceeds(updateDoc(doc(alice, 'events', 'ev1', 'rsvps', 'r1'), { paid: true }));
    // 集金済みの人も、自分のコメントなどは変更できる（paid はそのまま）
    await assertSucceeds(updateDoc(doc(bob, 'events', 'ev1', 'rsvps', 'r1'), { comment: '払いました' }));
    await assertFails(updateDoc(doc(bob, 'events', 'ev1', 'rsvps', 'r1'), { paid: false }));
    await assertFails(updateDoc(doc(alice, 'events', 'ev1', 'rsvps', 'r1'), { paid: 'yes' }));
});

// ===== 日程調整 =====

const scheduleExtra = {
    type: 'schedule', date: '', startTime: '', endTime: '',
    candidates: [{ id: 'c1', date: '2026-12-10', startTime: '19:00' }, { id: 'c2', date: '2026-12-11', startTime: '' }],
};

test('日程調整：作成でき、誰でも回答・修正できる', async () => {
    const alice = env.authenticatedContext('alice').firestore();
    await assertSucceeds(createEvent(alice, 'alice', 'sc', '1234', scheduleExtra));
    const bob = env.authenticatedContext('bob').firestore();
    const ref = doc(bob, 'events', 'sc', 'answers', 'a1');
    await assertSucceeds(setDoc(ref, { lastName: '山田', firstName: '太郎', answers: { c1: 'o', c2: 'x' }, comment: '', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ref, { answers: { c1: 't' }, updatedAt: serverTimestamp() }));
    // 〇△×が未選択でも登録できる（幹事が名前だけ追加する場合）
    await assertSucceeds(setDoc(doc(bob, 'events', 'sc', 'answers', 'a4'), { lastName: '佐藤', firstName: '', answers: {}, comment: '' }));
    // 初期の形式（name 1つ）の回答も修正できる
    await assertSucceeds(setDoc(doc(bob, 'events', 'sc', 'answers', 'a5'), { name: '鈴木', answers: {} }));
    await assertSucceeds(updateDoc(doc(bob, 'events', 'sc', 'answers', 'a5'), { lastName: '鈴木', firstName: '一郎', name: deleteField() }));
    // 名前なし・余計な項目は不可
    await assertFails(setDoc(doc(bob, 'events', 'sc', 'answers', 'a2'), { lastName: '', firstName: '', answers: {} }));
    await assertFails(setDoc(doc(bob, 'events', 'sc', 'answers', 'a3'), { name: 'x', answers: {}, paid: true }));
    // 回答の削除は管理者のみ
    await assertFails(deleteDoc(ref));
    await assertSucceeds(deleteDoc(doc(alice, 'events', 'sc', 'answers', 'a1')));
});

test('日程調整：出欠確認のイベントには回答を追加できない', async () => {
    await createEvent(env.authenticatedContext('alice').firestore(), 'alice');
    const bob = env.authenticatedContext('bob').firestore();
    await assertFails(setDoc(doc(bob, 'events', 'ev1', 'answers', 'a1'), { name: 'ボブ', answers: {} }));
});

test('日程調整：締切後は一般の人は回答できない', async () => {
    const alice = env.authenticatedContext('alice').firestore();
    await createEvent(alice, 'alice', 'sc', '1234', { ...scheduleExtra, deadline: '2020-01-01', deadlineAt: past() });
    const bob = env.authenticatedContext('bob').firestore();
    await assertFails(setDoc(doc(bob, 'events', 'sc', 'answers', 'a1'), { name: 'ボブ', answers: { c1: 'o' } }));
    await assertSucceeds(setDoc(doc(alice, 'events', 'sc', 'answers', 'a1'), { name: 'ボブ', answers: { c1: 'o' } }));
});

test('日程調整：決定と出欠確認への切り替えは管理者のみ（回答→名簿を一括で）', async () => {
    const alice = env.authenticatedContext('alice').firestore();
    await createEvent(alice, 'alice', 'sc', '1234', scheduleExtra);
    const bob = env.authenticatedContext('bob').firestore();
    await setDoc(doc(bob, 'events', 'sc', 'answers', 'a1'), { name: 'ボブ', answers: { c1: 'o' }, comment: '' });

    await assertFails(updateDoc(doc(bob, 'events', 'sc'), { decidedId: 'c1', date: '2026-12-10' }));
    await assertSucceeds(updateDoc(doc(alice, 'events', 'sc'), { decidedId: 'c1', date: '2026-12-10', startTime: '19:00' }));
    await assertFails(updateDoc(doc(alice, 'events', 'sc'), { type: 'party' }));

    const convert = (db) => {
        const batch = writeBatch(db);
        batch.set(doc(db, 'events', 'sc', 'rsvps', 'r1'), { lastName: 'ボブ', firstName: '', gender: '', category: '', status: '〇', comment: '', order: 0 });
        batch.delete(doc(db, 'events', 'sc', 'answers', 'a1'));
        batch.update(doc(db, 'events', 'sc'), { type: 'rsvp', candidates: deleteField(), decidedId: deleteField(), deadline: '', deadlineAt: null });
        return batch.commit();
    };
    await assertFails(convert(bob));
    await assertSucceeds(convert(alice));
});

test('削除前のパスワード再確認：正しいパスワードのときだけ自分の管理者登録を更新できる', async () => {
    const alice = env.authenticatedContext('alice').firestore();
    await createEvent(alice, 'alice');
    await assertFails(updateDoc(doc(alice, 'events', 'ev1', 'admins', 'alice'), { pin: '0000', createdAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(alice, 'events', 'ev1', 'admins', 'alice'), { pin: '1234', createdAt: serverTimestamp() }));
    const bob = env.authenticatedContext('bob').firestore();
    await assertFails(updateDoc(doc(bob, 'events', 'ev1', 'admins', 'alice'), { pin: '1234', createdAt: serverTimestamp() }));
});

// ===== 割り勘 =====

const warikanExtra = {
    type: 'warikan', date: '', members: [{ id: 'm1', name: '山田' }, { id: 'm2', name: '佐藤' }],
};
const expense = (extra = {}) => ({ title: 'お店代', amount: 12000, payerId: 'm1', participantIds: ['m1', 'm2'], createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra });

test('割り勘：作成でき、誰でも立て替えを記録・修正・削除できる', async () => {
    await assertSucceeds(createEvent(env.authenticatedContext('alice').firestore(), 'alice', 'wk', '1234', warikanExtra));
    const bob = env.authenticatedContext('bob').firestore();
    const ref = doc(bob, 'events', 'wk', 'expenses', 'e1');
    await assertSucceeds(setDoc(ref, expense()));
    await assertSucceeds(setDoc(doc(bob, 'events', 'wk', 'expenses', 'e7'), expense({ amount: 10000, fixedShares: { m1: 3000, m2: 7000 } })));
    await assertFails(setDoc(doc(bob, 'events', 'wk', 'expenses', 'e8'), expense({ fixedShares: 'x' })));
    await assertSucceeds(updateDoc(ref, { amount: 13000, updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(ref));
    // ログインしていない・不正な値は不可
    await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'events', 'wk', 'expenses', 'e2'), expense()));
    await assertFails(setDoc(doc(bob, 'events', 'wk', 'expenses', 'e3'), expense({ amount: 0 })));
    await assertFails(setDoc(doc(bob, 'events', 'wk', 'expenses', 'e4'), expense({ amount: 12.5 })));
    await assertFails(setDoc(doc(bob, 'events', 'wk', 'expenses', 'e5'), expense({ participantIds: [] })));
    await assertFails(setDoc(doc(bob, 'events', 'wk', 'expenses', 'e6'), expense({ memo: 'x' })));
});

test('割り勘：精算済みの記録は作成・削除できるが、書き換えはできない', async () => {
    await createEvent(env.authenticatedContext('alice').firestore(), 'alice', 'wk', '1234', warikanExtra);
    const bob = env.authenticatedContext('bob').firestore();
    const ref = doc(bob, 'events', 'wk', 'payments', 'p1');
    await assertSucceeds(setDoc(ref, { from: 'm2', to: 'm1', amount: 6000, createdAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { amount: 1 }));
    await assertSucceeds(deleteDoc(ref));
    await assertFails(setDoc(doc(bob, 'events', 'wk', 'payments', 'p2'), { from: 'm1', to: 'm1', amount: 100 }));
});

test('割り勘：出欠確認のイベントでも使えるが、日程調整では使えない', async () => {
    const alice = env.authenticatedContext('alice').firestore();
    await createEvent(alice, 'alice');
    await createEvent(alice, 'alice', 'sc', '1234', scheduleExtra);
    const bob = env.authenticatedContext('bob').firestore();
    await assertSucceeds(setDoc(doc(bob, 'events', 'ev1', 'expenses', 'e1'), expense({ payerId: 'r1', participantIds: ['r1', 'r2'] })));
    await assertFails(setDoc(doc(bob, 'events', 'sc', 'expenses', 'e1'), expense()));
    await assertFails(setDoc(doc(bob, 'events', 'nope', 'expenses', 'e1'), expense()));
});
