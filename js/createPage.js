// イベント作成画面
import { doc, collection, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { db } from './firebase.js';
import { showModal } from './ui.js';
import { eventFormHTML, setupEventForm, readEventForm } from './eventForm.js';

export function renderCreateEventPage(appDiv, user) {
    document.title = "新規イベント作成";

    appDiv.innerHTML = `
        <h1 class="text-xl md:text-2xl font-bold mb-6 text-center text-[#7B2C3A] tracking-wider">新規イベント作成</h1>
        <form id="createForm" autocomplete="off" onsubmit="return false;" class="px-1">
            ${eventFormHTML({}, { includePin: true })}
            <div class="pt-6 pb-6">
                <button id="createBtn" type="button" class="w-full bg-[#7B2C3A] text-white font-bold py-3 rounded-sm hover:bg-[#5A1F29] transition shadow-md tracking-wider disabled:opacity-60">イベントページを作成する</button>
            </div>
        </form>
    `;

    const form = document.getElementById('createForm');
    setupEventForm(form);

    const createBtn = document.getElementById('createBtn');
    createBtn.addEventListener('click', async () => {
        const result = readEventForm(form, { includePin: true });
        if (result.error) return showModal('alert', '入力エラー', result.error);

        createBtn.textContent = "作成中...";
        createBtn.disabled = true;

        try {
            // イベント本体・パスワード・管理者登録（この端末）を一括で保存
            // パスワードは誰も読めない場所（private/admin）にだけ保存する
            const eventRef = doc(collection(db, "events"));
            const batch = writeBatch(db);
            batch.set(eventRef, {
                ...result.data,
                ownerUid: user.uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, "events", eventRef.id, "private", "admin"), { pin: result.pin });
            batch.set(doc(db, "events", eventRef.id, "admins", user.uid), { pin: result.pin, createdAt: serverTimestamp() });
            await batch.commit();
            window.location.assign(`${window.location.pathname}?id=${eventRef.id}`);
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '通信エラーが発生しました。時間をおいてもう一度お試しください。');
            createBtn.textContent = "イベントページを作成する";
            createBtn.disabled = false;
        }
    });
}
