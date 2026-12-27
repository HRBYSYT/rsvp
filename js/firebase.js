// Firebase の初期化と匿名ログイン
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getFirestore, connectFirestoreEmulator } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { getAuth, signInAnonymously, onAuthStateChanged, connectAuthEmulator } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

// ※この設定値は公開されても問題ないもの（アクセス制御は firestore.rules で行う）
const firebaseConfig = {
    apiKey: "AIzaSyA3lQx9TI9CFN0Ww4sSGl56FAwYo-1YVQk",
    authDomain: "rsvp-d9e66.firebaseapp.com",
    projectId: "rsvp-d9e66",
    storageBucket: "rsvp-d9e66.firebasestorage.app",
    messagingSenderId: "483012227307",
    appId: "1:483012227307:web:1d8c35346a5cdd50da4eae",
    measurementId: "G-4PK6C23RPR"
};

// 手元のPC（localhost / 127.0.0.1）で開いたときは本番ではなくエミュレーターにつなぐ
export const isLocalDev = ['localhost', '127.0.0.1'].includes(window.location.hostname);

const app = initializeApp(isLocalDev ? { ...firebaseConfig, projectId: 'demo-rsvp' } : firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

if (isLocalDev) {
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
}

// 匿名ログイン（画面上は何も表示されない。端末ごとに自動で別のIDが割り当てられる）
// 何度呼んでもログインは1回だけ。画面の表示はこれを待たず、書き込む直前に待つ
let signIn = null;
export function ensureSignedIn() {
    if (!signIn) {
        signIn = startSignIn();
        signIn.catch(() => { signIn = null; }); // 失敗したら、次に呼ばれたときにやり直す
    }
    return signIn;
}

function startSignIn() {
    return new Promise((resolve, reject) => {
        const unsubscribe = onAuthStateChanged(auth, async (user) => {
            unsubscribe();
            if (user) return resolve(user);
            try {
                const cred = await signInAnonymously(auth);
                resolve(cred.user);
            } catch (e) {
                reject(e);
            }
        }, reject);
    });
}
