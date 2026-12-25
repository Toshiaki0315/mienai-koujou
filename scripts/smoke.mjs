// できあがった dist/index.html を、ほんとうのブラウザで file:// から開き、10日間を最後まで遊ぶ。
// 1280×800 と幅390px で、エラー、外への通信、横へのはみ出しがないことを確かめる。
// 使い方: npm run build のあとに npm run smoke。Chrome の場所は CHROME_PATH で変えられる。

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const page = pathToFileURL(resolve(process.argv[2] ?? 'dist', 'index.html')).href;
const chromePath = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((path) => path && existsSync(path));
if (!chromePath) throw new Error('Chrome が見つかりません。CHROME_PATH で場所を示してください');

/** 待っても条件がそろわなければ、何を待っていたかを伝えて止める */
async function until(what, check) {
  for (let i = 0; i < 300; i++) {
    const found = await check();
    if (found) return found;
    await sleep(50);
  }
  throw new Error(`時間内にそろいませんでした: ${what}`);
}

/** ページの中で使う道具。文字でボタンを探して押す */
const HELPERS = `
  window.find = (text) => [...document.querySelectorAll('button')].find(
    (b) => !b.disabled && b.offsetParent && b.textContent.includes(text));
  window.press = (text) => {
    const node = find(text);
    if (!node) throw new Error('ボタンがありません: ' + text);
    node.click();
  };`;

async function play({ width, height, calm }) {
  const profile = mkdtempSync(join(tmpdir(), 'mienai-smoke-'));
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--mute-audio',
      // 開くのは自分で作った1枚だけ。CI の仮の環境では、sandbox を作れないことがある
      ...(process.env.CI ? ['--no-sandbox'] : []),
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const closed = new Promise((done) => chrome.once('exit', done));
  try {
    const portFile = join(profile, 'DevToolsActivePort');
    const port = await until('Chrome の起動', () =>
      existsSync(portFile) ? readFileSync(portFile, 'utf8').split('\n')[0] : null,
    );
    const target = await until('ページの用意', async () => {
      const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => []);
      return list.find((t) => t.type === 'page');
    });
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((open, fail) => {
      socket.onopen = open;
      socket.onerror = () => fail(new Error('Chrome につながりません'));
    });

    const problems = [];
    const waiting = new Map();
    let last = 0;
    socket.onmessage = ({ data }) => {
      const { id, method, params, result, error } = JSON.parse(data);
      if (id) {
        const { done, fail } = waiting.get(id);
        waiting.delete(id);
        if (error) fail(new Error(error.message));
        else done(result);
      } else if (method === 'Runtime.exceptionThrown')
        problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
      else if (method === 'Runtime.consoleAPICalled' && params.type === 'error')
        problems.push(`console.error: ${JSON.stringify(params.args)}`);
      else if (method === 'Network.requestWillBeSent' && !/^(data:|about:)/.test(params.request.url))
        if (!params.request.url.startsWith(page)) problems.push(`通信: ${params.request.url}`);
    };
    const send = (method, params = {}) =>
      new Promise((done, fail) => {
        waiting.set(++last, { done, fail });
        socket.send(JSON.stringify({ id: last, method, params }));
      });
    const run = async (expression) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
      return result.value;
    };
    const expectTrue = async (what, expression) => {
      if (!(await run(expression))) problems.push(what);
    };
    const fits = (where) =>
      expectTrue(`${where}が横にはみ出しています`, 'document.documentElement.scrollWidth <= innerWidth');

    for (const domain of ['Page', 'Runtime', 'Network']) await send(`${domain}.enable`);
    const mobile = width < 768;
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    if (calm)
      await send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });

    await send('Page.navigate', { url: `${page}?seed=1` });
    await until('はじめの画面', () =>
      run(`document.readyState === 'complete' && !!document.querySelector('.start .primary')`),
    );
    await run(HELPERS);
    await fits('はじめの画面');
    await run(`press('月曜の朝から始める')`);

    for (let day = 1; day <= 10; day++) {
      await run(`if (document.querySelector('dialog[open]')) press('わかりました')`);
      if (day === 1) await run(`document.querySelector('[aria-label="朝会を始める"]').click()`);
      const retro = `document.querySelector('[aria-label="ふりかえりを今日開く"]')`;
      if (day === 5) await run(`${retro}.click()`);
      else await expectTrue(`${day}日目にふりかえりを選べるかどうかが違います`, `!!${retro} === ${day === 10}`);
      await fits(`${day}日目の朝`);
      await run(`press(find('これで始める') ? 'これで始める' : 'このまま始める')`);
      if (day === 1) await sleep(500);
      await until(`${day}日目の昼の床`, () => run(`document.querySelector('canvas').width > 0`));
      await run(`press('夕方まで飛ばす')`);
      await fits(`${day}日目の夕方`);
      if (day === 5) await expectTrue('ふりかえりで考えたことが出ていません', `!!document.querySelector('.retro-note')`);
      if (day % 5) {
        await run(`press('曜の朝へ')`);
        continue;
      }
      await run(`press('答え合わせへ')`);
      // 動きを減らす設定なら、描くのを待たずに読み始められる
      if (calm) await until('答え合わせ', () => run(`!document.querySelector('.after').hidden`));
      else await run(`press('最後まで描く')`);
      await expectTrue('答え合わせのあと、説明を飛ばした所に移っています', `document.activeElement.matches('.after h2')`);
      await fits('答え合わせ');
      await run(`press('${day === 5 ? '第2週の月曜' : '結果'}')`);
    }
    await expectTrue('結果の画面が出ていません', `document.body.innerText.includes('10日間の結果')`);
    await fits('結果');
    socket.close();
    return problems;
  } finally {
    chrome.kill();
    await closed;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

const SCREENS = [
  { name: '1280×800', width: 1280, height: 800, calm: false },
  { name: '390×844、動きを減らす設定', width: 390, height: 844, calm: true },
];
const results = await Promise.all(
  SCREENS.map((screen) => play(screen).catch((error) => [error.message])),
);
results.forEach((problems, i) => {
  const { name } = SCREENS[i];
  if (!problems.length) console.log(`${name}：10日間を最後まで遊べました`);
  else console.error(`${name}：問題があります\n- ${problems.join('\n- ')}`);
});
process.exit(results.some((problems) => problems.length) ? 1 : 0);
