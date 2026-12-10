// 画面のコードを読んで確かめること（ブラウザを使わずに確かめられる範囲）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const jsFiles = readdirSync(new URL('../js/', import.meta.url)).filter((f) => f.endsWith('.js'));

test('外から来た文字を HTML として入れる書き方を使っていない（innerHTML など）', () => {
  for (const f of jsFiles) {
    const src = read(`js/${f}`);
    for (const bad of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'createContextualFragment', 'eval(', 'new Function']) {
      assert.ok(!src.includes(bad), `${f} に ${bad}`);
    }
  }
});

test('曲名に <img onerror> を入れても、文字として扱われる（el はテキストノードで入れる）', () => {
  const app = read('js/app.js');
  // 子は Node でなければ String にして append（＝テキストノード）、text は textContent
  assert.match(app, /n\.append\(c instanceof Node \? c : String\(c\)\)/);
  assert.match(app, /else if \(k === 'text'\) n\.textContent = v;/);
  // 曲名・動画の題・チャンネルは text で入れている
  assert.match(app, /el\('div', \{ class: 't1', text: song\.title \}\)/);
  assert.match(app, /text: c\.title \|\| 'YouTube の動画'/);
  assert.match(app, /text: c\.channel/);
  assert.match(app, /text: song\.video\.title \|\| 'YouTube の動画'/);
});

test('fetch をオブジェクトの持ち物として呼んでいない', () => {
  for (const f of jsFiles) {
    const src = read(`js/${f}`);
    assert.ok(!/\.\s*fetch(er|Fn)?\s*\(/.test(src.replace(/globalThis\.fetch(?!\s*\()/g, '')), `${f} で .fetch( の形`);
  }
});

test('デモと作り物の検索・プレーヤーは外へ通信しない', () => {
  const demo = read('js/demo.js');
  assert.ok(!/https?:\/\//.test(demo.replace(/https:\/\/example\.com\/demo-post-/g, '')));
  const app = read('js/app.js');
  // デモでは本物の検索・本物のプレーヤー・サムネイルの画像を使わない
  assert.match(app, /const search = DEMO\s*\? \(song\) => fakeSearch\(song\)/);
  assert.match(app, /if \(DEMO\) \{\s*player = createFakePlayer/);
  assert.match(app, /if \(DEMO\) \{\s*\/\/ デモは外の画像を読まない/);
});

test('index.html: viewport-fit=cover・manifest・apple-touch-icon・モジュール', () => {
  const html = read('index.html');
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /rel="manifest" href="manifest\.webmanifest"/);
  assert.match(html, /rel="apple-touch-icon" href="icons\/apple-touch-icon\.png"/);
  assert.match(html, /<script type="module" src="js\/app\.js">/);
  assert.ok(!/src="\//.test(html) && !/href="\//.test(html), 'パスは相対で書く（Pages のサブパス）');
});

test('manifest: standalone・名前「曲リスト」・192/512 のアイコン（実物の大きさも合う）', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.display, 'standalone');
  assert.equal(m.name, '曲リスト');
  assert.equal(m.start_url, './');
  for (const size of [192, 512]) {
    const icon = m.icons.find((i) => i.sizes === `${size}x${size}`);
    assert.ok(icon);
    const buf = readFileSync(new URL(`../${icon.src}`, import.meta.url));
    assert.equal(buf.readUInt32BE(16), size);
    assert.equal(buf.readUInt32BE(20), size);
  }
  const apple = readFileSync(new URL('../icons/apple-touch-icon.png', import.meta.url));
  assert.equal(apple.readUInt32BE(16), 180);
});

test('CSS: 入力欄の文字は 16px 以上・押すところは 44px・ノッチとホームバーをよける・dvh', () => {
  const css = read('styles.css');
  assert.match(css, /\.search input \{[^}]*font-size: 16px/);
  assert.match(css, /\.field-input \{[^}]*font-size: 17px/);
  const sizes = [...css.matchAll(/font-size:\s*(\d+)px/g)];
  assert.ok(sizes.length > 0);
  for (const sel of ['.nav-btn', '.seg-item', '.link-btn', '.pill-btn', '.mark-btn', '.alert-btn']) {
    const re = new RegExp(`${sel.replace('.', '\\.')} \\{[^}]*min-height: 44px`);
    assert.match(css, re, sel);
  }
  assert.match(css, /\.icon-btn \{[^}]*width: 44px; height: 44px/);
  assert.match(css, /\.cell \{[^}]*min-height: 44px/);
  assert.match(css, /\.switch \{[^}]*height: 44px/);
  assert.match(css, /\.handle \{[^}]*width: 44px; height: 44px/);
  assert.match(css, /env\(safe-area-inset-top/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /100dvh/);
  assert.ok(!/100vh/.test(css));
  assert.match(css, /@media \(prefers-color-scheme: dark\)/);
});

test('サムネイル: 一覧の CSS 幅は 48px、撮った動画から作る画像は幅 240px', () => {
  assert.match(read('styles.css'), /\.thumb\s*\{[^}]*\bwidth:\s*48px\s*;/);
  assert.match(read('js/myvideo.js'), /const WIDTH = 240;/);
  assert.match(read('js/myvideo.js'), /canvas\.width = WIDTH;/);
});
