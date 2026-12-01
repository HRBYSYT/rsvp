/** @type {import('tailwindcss').Config} */
export default {
    // ここに書いたファイルの中で使われているクラスだけが styles.css に含まれる
    content: ['./index.html', './schedule/index.html', './warikan/index.html', './articles/**/*.html', './app.js', './js/**/*.js'],
    theme: { extend: {} },
    plugins: [],
};
