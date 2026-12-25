// できあがった dist/index.html を、ほんとうのブラウザで file:// から開き、10日間を最後まで遊んで、次の期へも続ける。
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

/** Chrome が答えないまま固まったときに、あきらめるまでの時間（ミリ秒） */
const REPLY_LIMIT = 20_000;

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

async function play({ width, height, calm, seed, plan }) {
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
        // 待つのをやめたあとに届いた答えは、使わない
        if (!waiting.has(id)) return;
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
        const id = ++last;
        const timer = setTimeout(() => {
          waiting.delete(id);
          fail(new Error(`Chrome が答えません: ${method}`));
        }, REPLY_LIMIT);
        const settle = (then) => (value) => {
          clearTimeout(timer);
          then(value);
        };
        waiting.set(id, { done: settle(done), fail: settle(fail) });
        socket.send(JSON.stringify({ id, method, params }));
      });
    const run = async (expression) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
      return result.value;
    };
    const expectTrue = async (what, expression) => {
      if (!(await run(expression))) problems.push(what);
    };
    const expectHeading = (where) =>
      expectTrue(`${where}で、キーボードの位置が見出しに移っていません`, `document.activeElement.matches('h1')`);
    /** 画面の出だしのことば。どこで止まったかを知る手がかりにする */
    const whereAmI = () =>
      run(`document.body.innerText.replace(/\\s+/g, ' ').slice(0, 300)`).catch(() => '（読み取れません）');
    // スマートフォンの設定では、はみ出すと innerWidth も広がるので、決めた幅と比べる
    const fits = (where) =>
      expectTrue(`${where}が横にはみ出しています`, `document.documentElement.scrollWidth <= ${width}`);

    for (const domain of ['Page', 'Runtime', 'Network']) await send(`${domain}.enable`);
    const mobile = width < 768;
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    if (calm)
      await send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });

    const playThrough = async () => {
      await send('Page.navigate', { url: `${page}?seed=${seed}` });
      await until('はじめの画面', () =>
        run(`document.readyState === 'complete' && !!document.querySelector('.start .primary')`),
      );
      await run(HELPERS);
      await fits('はじめの画面');
      await playTerm(1, plan);
      await expectTrue('1期目に、週ごとの移り変わりが出ています', `!document.querySelector('.week-log')`);

      // 続けると、次の期も最後まで遊べる
      const goOn = async () => {
        await run(`press('この工場で続ける')`);
        await expectTrue('次の期の始まりの画面が出ていません', `document.body.innerText.includes('第2期（第3週と第4週）が始まります')`);
        await expectHeading('次の期の始まりの画面');
      };
      // 押し間違えても、同じ結果に戻れる
      const before = await run('document.body.innerText');
      for (const leave of [goOn, () => run(`press('別の工場で')`)]) {
        await leave();
        await expectHeading('始める前の画面');
        await run(`press('結果に戻る')`);
        await expectHeading('戻った結果の画面');
        if ((await run('document.body.innerText')) !== before) problems.push('戻ったら、結果が変わっています');
      }
      await goOn();
      await fits('次の期の始まりの画面');
      await playTerm(2, {});
      await expectTrue('4週間の移り変わりが並んでいません', `document.querySelectorAll('.week-log li').length === 4`);
      await expectTrue('第3期へ進むボタンがありません', `!!find('第3期へ')`);
    };
    const playTerm = async (term, plan) => {
      await run(`press('月曜の朝から始める')`);

      for (let day = 1; day <= 10; day++) {
        await run(`if (document.querySelector('dialog[open]')) press('わかりました')`);
        const retro = `document.querySelector('[aria-label="ふりかえりを今日開く"]')`;
        await expectTrue(`${day}日目にふりかえりを選べるかどうかが違います`, `!!${retro} === ${day % 5 === 0}`);
        const [tool, spot] = plan[day] ?? [];
        const choose = `document.querySelector('[aria-label="${tool}"]')`;
        if (spot) {
          // 場所を選ぶのをいちどやめても、説明を開いたまま、同じボタンに戻る
          await run(`document.querySelector('.tool-note').open = true`);
          await run(`${choose}.click()`);
          await run(`${choose}.click()`);
          await expectTrue('場所を選ぶのをやめたあと、押したボタンに戻っていません', `document.activeElement === ${choose}`);
          await expectTrue('一覧を作り直したら、開いた説明が閉じました', `document.querySelector('.tool-note').open`);
        }
        if (tool) await run(`${choose}.click()`);
        if (spot) await run(`document.querySelector('.spots [aria-label="${spot}に置く"]').click()`);
        await fits(`${day}日目の朝`);
        await run(`press(find('これで始める') ? 'これで始める' : 'このまま始める')`);
        await expectTrue('昼が始まったとき、一時停止のボタンに移っていません', `document.activeElement.textContent === '一時停止'`);
        if (day === 1) await sleep(500);
        await until(`${day}日目の昼の床`, () => run(`document.querySelector('canvas').width > 0`));
        await run(`press('夕方まで飛ばす')`);
        await fits(`${day}日目の夕方`);
        if (tool === 'ふりかえりを今日開く')
          await expectTrue('ふりかえりで考えたことが出ていません', `!!document.querySelector('.retro-note')`);
        if (day % 5) {
          await run(`press('曜の朝へ')`);
          continue;
        }
        await run(`press('答え合わせへ')`);
        if (!calm) await expectHeading('答え合わせ');
        // 動きを減らす設定なら、描くのを待たずに読み始められる
        if (calm) {
          await until('答え合わせ', () => run(`!document.querySelector('.after').hidden`));
          await expectTrue('ひとりでに描き終えたのに、選んでいる所が動きました', `!document.activeElement.closest('.after')`);
        } else {
          await run(`find('最後まで描く').focus()`);
          await run(`press('最後まで描く')`);
          await expectTrue('答え合わせを描き終えたあと、すぐ上のことばに移っていません', `document.activeElement.matches('.caption')`);
          await expectTrue(
            '答え合わせを描き終えたあと、選んでいる所が画面の外にあります',
            `(({ top, bottom }) => top >= 0 && bottom <= innerHeight)(document.activeElement.getBoundingClientRect())`,
          );
        }
        await fits('答え合わせ');
        await expectTrue('先週からの変化が出るのは、2期目からです', `!!document.querySelector('.week-change') === ${term > 1}`);
        await run(`press('${day === 5 ? `第${term * 2}週の月曜` : '結果'}')`);
      }
      await expectTrue('結果の画面が出ていません', `document.body.innerText.includes('10日間の結果')`);
      await expectHeading('結果の画面');
      await fits('結果');
    };
    try {
      await playThrough();
    } catch (error) {
      problems.push(error.message);
    }
    if (problems.length) problems.push(`そのときの画面: ${await whereAmI()}`);
    socket.close();
    return problems;
  } finally {
    chrome.kill();
    await closed;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

const [STANDUP, RETRO] = ['朝会を始める', 'ふりかえりを今日開く'];
/** plan は、何日目の朝に、どのボタンを押し、どこに置くか */
const SCREENS = [
  { name: '1280×800', width: 1280, height: 800, calm: false, seed: 1, plan: { 1: [STANDUP], 5: [RETRO] } },
  {
    name: '390×844、動きを減らす設定',
    width: 390,
    height: 844,
    calm: true,
    seed: 12,
    plan: {
      1: [STANDUP],
      2: ['かんばんを置く', '入口'],
      5: [RETRO],
      6: ['チャットを始める'],
      8: ['入口のかんばんを動かす', '通路'],
      10: [RETRO],
    },
  },
];
const results = await Promise.all(
  SCREENS.map((screen) => play(screen).catch((error) => [error.message])),
);
results.forEach((problems, i) => {
  const { name } = SCREENS[i];
  if (!problems.length) console.log(`${name}：10日間を最後まで遊び、次の期も続けられました`);
  else console.error(`${name}：問題があります\n- ${problems.join('\n- ')}`);
});
process.exit(results.some((problems) => problems.length) ? 1 : 0);
