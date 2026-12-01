// フッター（プライバシーポリシー・免責事項のモーダル、お問い合わせ、コピーライトの年）
import { showModal } from './ui.js';

export function setupFooter() {
    // コピーライトの年を自動で今年にする
    const year = document.getElementById('copyrightYear');
    if (year) year.textContent = String(new Date().getFullYear());

    // フッターのリンク → モーダルを開く
    document.querySelectorAll('[data-modal]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const dialog = document.getElementById(btn.dataset.modal);
            if (!dialog) return;
            dialog.showModal();
            dialog.querySelector('.legal-body').scrollTop = 0;
        });
    });

    document.querySelectorAll('dialog.legal-modal').forEach((dialog) => {
        // ×ボタンで閉じる
        dialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dialog.close()));
        // 外側（暗い部分）を押したら閉じる
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog) dialog.close();
        });
    });

    // 記事のページなどから /#privacy・/#disclaimer で来たら、そのモーダルを開く
    const fromHash = { '#privacy': 'privacyModal', '#disclaimer': 'disclaimerModal' }[window.location.hash];
    if (fromHash) document.getElementById(fromHash)?.showModal();

    // お問い合わせ：URL未設定（href="#"）の間は「準備中」と表示
    const contact = document.getElementById('contactLink');
    if (contact) {
        contact.addEventListener('click', (e) => {
            if (contact.getAttribute('href') === '#') {
                e.preventDefault();
                showModal('alert', 'お問い合わせ', 'お問い合わせフォームは準備中です。');
            }
        });
    }
}
