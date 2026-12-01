// 割り勘の計算（画面に依存しない処理）
//
// 立て替え（expense）: { amount, payerId, participantIds }
// 精算済みの支払い（payment）: { from, to, amount }  … from が to に払った
// 収支（balance）: 立て替えた額 − 自分の負担額 ＋ 払った精算 − 受け取った精算
//   プラス … まだ受け取る人 ／ マイナス … まだ払う人

// 1件の立て替えを、参加者で割る（1円単位）
// 割り切れない端数は、立て替えた人が参加者にいればその人が持つ（他の人が多く払わないように）。
// いなければ、参加者の先頭から1円ずつ持つ
export function splitShares(amount, participantIds, payerId) {
    const ids = participantIds.filter((id, i) => participantIds.indexOf(id) === i);
    const n = ids.length;
    const shares = new Map();
    if (n === 0 || !(amount > 0)) return shares;
    const base = Math.floor(amount / n);
    let rest = amount - base * n;
    ids.forEach((id) => shares.set(id, base));
    if (rest > 0 && shares.has(payerId)) {
        shares.set(payerId, base + rest);
        rest = 0;
    }
    for (let i = 0; rest > 0; i++, rest--) shares.set(ids[i], shares.get(ids[i]) + 1);
    return shares;
}

// 1件の立て替えの、各参加者の負担額
// fixedShares（{ メンバーID: 金額 }）で金額を指定した人はその額、残りの人は残りの金額を均等に割る
export function expenseShares(e) {
    const ids = (e.participantIds || []).filter((id, i, a) => a.indexOf(id) === i);
    const fixed = e.fixedShares || {};
    const isFixed = (id) => Number.isInteger(fixed[id]) && fixed[id] >= 0;
    const fixedIds = ids.filter(isFixed);
    const others = ids.filter((id) => !isFixed(id));
    const fixedSum = fixedIds.reduce((sum, id) => sum + fixed[id], 0);
    const shares = splitShares(Math.max(0, e.amount - fixedSum), others, e.payerId);
    fixedIds.forEach((id) => shares.set(id, fixed[id]));
    return new Map(ids.map((id) => [id, shares.get(id) || 0]));
}

// 金額指定の入力チェック。問題なければ null、あればメッセージ
export function checkFixedShares(amount, participantIds, fixedShares) {
    const ids = participantIds.filter((id) => Number.isInteger(fixedShares[id]));
    const sum = ids.reduce((s, id) => s + fixedShares[id], 0);
    const restCount = participantIds.length - ids.length;
    if (sum > amount) return `指定した金額の合計（${sum.toLocaleString()}円）が、金額（${amount.toLocaleString()}円）を超えています。`;
    if (restCount === 0 && sum !== amount) return `指定した金額の合計（${sum.toLocaleString()}円）が、金額（${amount.toLocaleString()}円）と合いません。あと${(amount - sum).toLocaleString()}円です。`;
    return null;
}

// メンバーごとの 立て替えた額・負担額・収支
export function computeBalances(memberIds, expenses, payments = []) {
    const rows = new Map();
    const row = (id) => {
        if (!rows.has(id)) rows.set(id, { id, paid: 0, owed: 0, sent: 0, received: 0, balance: 0 });
        return rows.get(id);
    };
    memberIds.forEach(row);
    expenses.forEach((e) => {
        if (!(e.amount > 0) || !e.payerId) return;
        row(e.payerId).paid += e.amount;
        expenseShares(e).forEach((share, id) => { row(id).owed += share; });
    });
    payments.forEach((p) => {
        if (!(p.amount > 0)) return;
        row(p.from).sent += p.amount;
        row(p.to).received += p.amount;
    });
    rows.forEach((r) => { r.balance = r.paid - r.owed + r.sent - r.received; });
    return rows;
}

// 収支から「誰が誰にいくら払えばよいか」を求める（なるべく少ない回数になるように）
// 払う額の大きい人から、受け取る額の大きい人へ順に割り当てる
export function computeTransfers(balances) {
    const creditors = [];
    const debtors = [];
    balances.forEach((r) => {
        if (r.balance > 0) creditors.push({ id: r.id, amount: r.balance });
        else if (r.balance < 0) debtors.push({ id: r.id, amount: -r.balance });
    });
    creditors.sort((a, b) => b.amount - a.amount);
    debtors.sort((a, b) => b.amount - a.amount);

    const transfers = [];
    let i = 0;
    let j = 0;
    while (i < debtors.length && j < creditors.length) {
        const amount = Math.min(debtors[i].amount, creditors[j].amount);
        if (amount > 0) transfers.push({ from: debtors[i].id, to: creditors[j].id, amount });
        debtors[i].amount -= amount;
        creditors[j].amount -= amount;
        if (debtors[i].amount === 0) i++;
        if (creditors[j].amount === 0) j++;
    }
    return transfers;
}
