// イベント作成画面（出欠確認 / 日程調整 を選んで作成）
import { doc, collection, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { db } from './firebase.js';
import { showModal } from './ui.js';
import { APP_ROOT } from './utils.js';
import { eventFormHTML, setupEventForm, readEventForm } from './eventForm.js';
import { scheduleFormHTML, setupScheduleForm, readScheduleForm } from './scheduleForm.js';
import { warikanFormHTML, setupWarikanForm, readWarikanForm } from './warikanForm.js';

const MODES = {
    rsvp: {
        label: '出欠確認',
        sub: '日にちが決まっている',
        note: '日にちが決まっている集まりの、出欠・会費の集金をまとめて管理できます。',
        button: '出欠確認ページを作成する',
        html: () => eventFormHTML({}, { includePin: true }),
        setup: (form) => setupEventForm(form),
        read: (form) => readEventForm(form, { includePin: true }),
    },
    schedule: {
        label: '日程調整',
        sub: '候補日から決めたい',
        note: '候補日にみんなが〇△×で回答。日程が決まったら、そのまま出欠確認ページに切り替えられます。',
        button: '日程調整ページを作成する',
        html: () => scheduleFormHTML({}, { includePin: true }),
        setup: (form) => setupScheduleForm(form),
        read: (form) => readScheduleForm(form, { includePin: true }),
    },
    warikan: {
        label: '割り勘',
        sub: '立て替えを精算',
        note: '旅行や集まりで誰かが立て替えたお金を記録すると、誰が誰にいくら払えばよいかを自動で計算します。',
        button: '割り勘ページを作成する',
        html: () => warikanFormHTML({}, { includePin: true }),
        setup: (form) => setupWarikanForm(form),
        read: (form) => readWarikanForm(form, { includePin: true }),
    },
};

export function renderCreateEventPage(appDiv, user) {
    // タイトルは各ページの HTML のもの（検索結果に出る）をそのまま使う

    // ?new=schedule のような指定、または機能ごとのページ（/schedule/ など）の body の data-mode で最初のタブを決める
    const requested = new URLSearchParams(window.location.search).get('new') || document.body.dataset.mode;
    const initialMode = MODES[requested] ? requested : 'rsvp';

    appDiv.innerHTML = `
        <h1 class="text-xl md:text-2xl font-bold mb-5 text-center text-[#7B2C3A] tracking-wider">新規イベント作成</h1>
        <div class="grid grid-cols-3 gap-1.5 md:gap-2 mb-3 px-1" role="tablist">
            ${Object.entries(MODES).map(([key, m]) => `
                <button type="button" role="tab" data-mode="${key}" class="mode-tab py-2.5 px-1 md:px-2 rounded-sm border-2 transition text-center">
                    <span class="block font-bold text-sm md:text-base tracking-wider">${m.label}</span>
                    <span class="block text-[9px] md:text-xs mt-0.5 opacity-80 leading-tight">${m.sub}</span>
                </button>`).join('')}
        </div>
        <p id="modeNote" class="text-xs text-stone-500 mb-5 px-1 leading-relaxed"></p>
        <form id="createForm" autocomplete="off" onsubmit="return false;" class="px-1"></form>
        <div class="pt-6 pb-6 px-1">
            <button id="createBtn" type="button" class="w-full bg-[#7B2C3A] text-white font-bold py-3 rounded-sm hover:bg-[#5A1F29] transition shadow-md tracking-wider disabled:opacity-60"></button>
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
            tab.classList.toggle('bg-[#7B2C3A]', active);
            tab.classList.toggle('text-white', active);
            tab.classList.toggle('border-[#7B2C3A]', active);
            tab.classList.toggle('bg-white', !active);
            tab.classList.toggle('text-stone-600', !active);
            tab.classList.toggle('border-stone-200', !active);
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
            window.location.assign(`${APP_ROOT}?id=${eventRef.id}`);
        } catch (e) {
            console.error(e);
            await showModal('alert', 'エラー', '通信エラーが発生しました。時間をおいてもう一度お試しください。');
            createBtn.textContent = MODES[mode].button;
            createBtn.disabled = false;
        }
    });
}
