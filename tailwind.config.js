/** @type {import('tailwindcss').Config} */
export default {
    // ここに書いたファイルの中で使われているクラスだけが styles.css に含まれる
    content: ['./index.html', './schedule/index.html', './warikan/index.html', './articles/**/*.html', './app.js', './js/**/*.js'],
    theme: {
        extend: {
            // 丸ゴシック（〇△× の丸みと合わせる）。読み込めないときは端末の標準フォント
            fontFamily: { sans: ['"Zen Maru Gothic"', 'system-ui', '-apple-system', '"Hiragino Sans"', '"Noto Sans JP"', 'sans-serif'] },
        },
    },
    plugins: [],
};
