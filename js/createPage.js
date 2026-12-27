// イベント作成画面（出欠確認 / 日程調整 を選んで作成）
import { doc, collection, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { db, ensureSignedIn } from './firebase.js';
import { showModal } from './ui.js';
import { eventPath } from './utils.js';
import { eventFormHTML, setupEventForm, readEventForm } from './eventForm.js';
import { scheduleFormHTML, setupScheduleForm, readScheduleForm } from './scheduleForm.js';
import { warikanFormHTML, setupWarikanForm, readWarikanForm } from './warikanForm.js';

const MODES = {
    rsvp: {
        label: '出欠確認',
        note: '日にちが決まっている集まりの、出欠・会費の集金をまとめて管理できます。',
        button: '出欠確認ページを作成する',
        html: () => eventFormHTML({}, { includePin: true, collapsible: true }),
        setup: (form) => setupEventForm(form),
        read: (form) => readEventForm(form, { includePin: true }),
    },
    schedule: {
        label: '日程調整',
        note: '候補日にみんなが〇△×で回答。日程が決まったら、そのまま出欠確認ページに切り替えられます。',
        button: '日程調整ページを作成する',
        html: () => scheduleFormHTML({}, { includePin: true }),
        setup: (form) => setupScheduleForm(form),
        read: (form) => readScheduleForm(form, { includePin: true }),
    },
    warikan: {
        label: '割り勘',
        note: '旅行や集まりで誰かが立て替えたお金を記録すると、誰が誰にいくら払えばよいかを自動で計算します。',
        button: '割り勘ページを作成する',
        html: () => warikanFormHTML({}, { includePin: true }),
        setup: (form) => setupWarikanForm(form),
        read: (form) => readWarikanForm(form, { includePin: true }),
    },
};

export function renderCreateEventPage(appDiv) {
    // タイトルは各ページの HTML のもの（検索結果に出る）をそのまま使う

    // ?new=schedule のような指定、または機能ごとのページ（/schedule/ など）の body の data-mode で最初のタブを決める
    const requested = new URLSearchParams(window.location.search).get('new') || document.body.dataset.mode;
    const initialMode = MODES[requested] ? requested : 'rsvp';

    appDiv.innerHTML = `
        <h1 class="text-[1.375rem] md:text-[1.75rem] font-bold mb-1 text-center text-[#2B2523]">イベントを作成</h1>
        <p class="text-center text-sm text-stone-600 mb-5">登録不要・無料。作ったページのURLを送るだけで使えます。</p>
        <div class="grid grid-cols-3 gap-1 p-1 mb-3 bg-[#EFE9DF] rounded-lg" role="tablist" aria-label="作るものを選ぶ">
            ${Object.entries(MODES).map(([key, m]) => `
                <button type="button" role="tab" data-mode="${key}" class="mode-tab min-h-[44px] px-1 rounded-md text-sm md:text-base font-bold transition">${m.label}</button>`).join('')}
        </div>
        <p id="modeNote" class="text-sm text-stone-600 mb-6 px-1 leading-relaxed"></p>
        <form id="createForm" autocomplete="off" onsubmit="return false;" class="px-1"></form>
        <div class="pt-6 pb-6 px-1">
            <button id="createBtn" type="button" class="w-full min-h-[52px] bg-[#7B2C3A] text-white text-base font-bold py-3 rounded-md hover:bg-[#5A1F29] transition shadow-md tracking-wider disabled:opacity-60"></button>
        </div>
    `;

    const form = document.getElementById('createForm');
    const createBtn = document.getElementById('createBtn');
    let mode = null;

    function switchMode(next) {
        if (next === mode) return;
        mode = next;
        const m = MODES[mode];
        appDiv.querySelectorAll('.mode-tab').forEach((tab) => {
            const active = tab.getAttribute('data-mode') === mode;
            tab.setAttribute('aria-selected', String(active));
            // 選んでいるタブは白く浮かせる（切り替えスイッチの見た目）
            tab.classList.toggle('bg-white', active);
            tab.classList.toggle('text-[#7B2C3A]', active);
            tab.classList.toggle('shadow-[0_1px_3px_rgba(43,37,35,0.18)]', active);
            tab.classList.toggle('text-stone-600', !active);
            tab.classList.toggle('hover:text-[#2B2523]', !active);
        });
        document.getElementById('modeNote').textContent = m.note;
        form.innerHTML = m.html();
        m.setup(form);
        createBtn.textContent = m.button;
    }

    appDiv.querySelectorAll('.mode-tab').forEach((tab) => {
        tab.addEventListener('click', () => switchMode(tab.getAttribute('data-mode')));
    });
    switchMode(initialMode);

    createBtn.addEventListener('click', async () => {
        const result = MODES[mode].read(form);
        if (result.error) return showModal('alert', '入力エラー', result.error);

        createBtn.textContent = "作成中...";
        createBtn.disabled = true;

        try {
            // イベント本体・パスワード・管理者登録（この端末）を一括で保存
            // パスワードは誰も読めない場所（private/admin）にだけ保存する
            const user = await ensureSignedIn();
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
            // 作成直後だけ「みんなに送りましょう」の案内を出す（created=1 は表示後に URL から消す）
            window.location.assign(`${eventPath(result.data.type, eventRef.id)}&created=1`);
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '通信エラーが発生しました。時間をおいてもう一度お試しください。');
            createBtn.textContent = MODES[mode].button;
            createBtn.disabled = false;
        }
    });
}
