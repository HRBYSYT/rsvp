// 割り勘の計算のテスト（実行: npm run test:unit）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitShares, expenseShares, checkFixedShares, computeBalances, computeTransfers } from '../js/settle.js';

const total = (m) => [...m.values()].reduce((a, b) => a + b, 0);

test('割り切れる金額は均等に割る', () => {
    const s = splitShares(9000, ['a', 'b', 'c'], 'a');
    assert.deepEqual([...s.values()], [3000, 3000, 3000]);
});

test('端数は立て替えた人が持つ（参加者にいる場合）', () => {
    const s = splitShares(10000, ['a', 'b', 'c'], 'b');
    assert.equal(s.get('a'), 3333);
    assert.equal(s.get('b'), 3334);
    assert.equal(s.get('c'), 3333);
    assert.equal(total(s), 10000);
});

test('立て替えた人が参加者にいなければ、先頭から1円ずつ', () => {
    const s = splitShares(100, ['a', 'b', 'c'], 'z');
    assert.deepEqual([...s.values()], [34, 33, 33]);
});

test('収支と精算方法：合計がゼロになり、精算後は全員ゼロ', () => {
    const members = ['a', 'b', 'c', 'd'];
    const expenses = [
        { amount: 12000, payerId: 'a', participantIds: members },
        { amount: 3000, payerId: 'b', participantIds: ['b', 'c', 'd'] },
        { amount: 1001, payerId: 'c', participantIds: ['a', 'c'] },
    ];
    const balances = computeBalances(members, expenses);
    assert.equal([...balances.values()].reduce((s, r) => s + r.balance, 0), 0);
    const transfers = computeTransfers(balances);
    assert.ok(transfers.length <= members.length - 1);
    const after = computeBalances(members, expenses, transfers);
    after.forEach((r) => assert.equal(r.balance, 0, r.id));
});

test('精算済みの支払いは差し引かれる', () => {
    const expenses = [{ amount: 4000, payerId: 'a', participantIds: ['a', 'b'] }];
    let t = computeTransfers(computeBalances(['a', 'b'], expenses));
    assert.deepEqual(t, [{ from: 'b', to: 'a', amount: 2000 }]);
    t = computeTransfers(computeBalances(['a', 'b'], expenses, [{ from: 'b', to: 'a', amount: 2000 }]));
    assert.deepEqual(t, []);
});

test('負担額の指定：指定した人はその額、残りは均等', () => {
    const e = { amount: 10000, payerId: 'a', participantIds: ['a', 'b', 'c'], fixedShares: { b: 3000 } };
    const s = expenseShares(e);
    assert.deepEqual(Object.fromEntries(s), { a: 3500, b: 3000, c: 3500 });
    const all = expenseShares({ amount: 10000, payerId: 'a', participantIds: ['a', 'b'], fixedShares: { a: 3000, b: 7000 } });
    assert.deepEqual(Object.fromEntries(all), { a: 3000, b: 7000 });
    const t = computeTransfers(computeBalances(['a', 'b'], [{ amount: 10000, payerId: 'a', participantIds: ['a', 'b'], fixedShares: { a: 3000, b: 7000 } }]));
    assert.deepEqual(t, [{ from: 'b', to: 'a', amount: 7000 }]);
});

test('負担額の指定：合計が合わないときはエラー', () => {
    assert.equal(checkFixedShares(10000, ['a', 'b'], { a: 3000, b: 7000 }), null);
    assert.equal(checkFixedShares(10000, ['a', 'b', 'c'], { a: 3000 }), null);
    assert.match(checkFixedShares(10000, ['a', 'b'], { a: 3000, b: 6000 }), /合いません/);
    assert.match(checkFixedShares(10000, ['a', 'b'], { a: 11000 }), /超えています/);
});
