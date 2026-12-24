import './style.css';
import { checkMember, createGame, getResult, playDay } from './sim';
import { BALANCE } from './sim/balance';
import { button, el } from './screen/dom';
import { GameScreen } from './screen/game-screen';
import { publicDay, publicMorning } from './screen/public-day';
import { resultScreen } from './screen/result-screen';
import { reviewWeek } from './screen/review';
import { reviewScreen } from './screen/review-screen';
import { prepareSound } from './screen/sound';
import { weekdayOf } from './screen/words';

const app = document.querySelector<HTMLDivElement>('#app')!;
const screen = new GameScreen();
/** 「別の工場で」で選ぶ番号の範囲。研修で伝えやすいように、3けたまでにする */
const MAX_SEED = 999;
/** 最初の画面で選べる工場。番号を打たなくても、全員が同じ工場にそろえられるようにする */
const LISTED_SEEDS = [1, 2];

function seedFromUrl(): number {
  const seed = Number(new URLSearchParams(location.search).get('seed') ?? 1);
  return Number.isInteger(seed) ? seed : 1;
}

/** URL も書き換えて、読み直しても人に渡しても同じ工場になるようにする */
function writeSeedToUrl(seed: number): void {
  const url = new URL(location.href);
  url.searchParams.set('seed', String(seed));
  history.replaceState(null, '', url);
}

/** 今とは違う工場の番号 */
function pickOtherSeed(seed: number): number {
  const picked = 1 + Math.floor(Math.random() * (MAX_SEED - 1));
  const other = picked >= seed && seed >= 1 ? picked + 1 : picked;
  writeSeedToUrl(other);
  return other;
}

/** 画面を入れ替えて、上から見せる */
function show(node: HTMLElement): void {
  app.replaceChildren(node);
  scrollTo(0, 0);
}

/** 工場の番号を選ぶボタン。URL でほかの番号を指定していれば、それも並べる */
function factoryPicker(current: number, onPick: (seed: number) => void): HTMLElement {
  const label = el('span', '', '工場の番号');
  label.id = 'factory-label';
  const group = el('div', 'factories');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-labelledby', label.id);
  const seeds = [...new Set([...LISTED_SEEDS, current])];
  const buttons = seeds.map((seed) => button(String(seed), () => pick(seed)));
  const mark = (picked: number) =>
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(seeds[i] === picked)));
  const pick = (seed: number) => {
    mark(seed);
    onPick(seed);
  };
  mark(current);
  group.append(label, ...buttons);
  return group;
}

function showStart(): void {
  let seed = seedFromUrl();
  const main = el('main', 'start');
  const start = button('月曜の朝から始める', () => {
    prepareSound();
    play(seed);
  });
  start.className = 'primary';
  main.append(
    el('h1', '', '見えない工場（仮題）'),
    el(
      'p',
      '',
      '検査自動化プロジェクトの稼働開始まで、あと10日。メンバーは3人、カードは1人5枚です。',
    ),
    el(
      'p',
      '',
      'あなたは進行役です。作業も、命令もできません。できるのは、かんばんや朝会のような「場」を置くことだけです。',
    ),
    start,
    factoryPicker(seed, (picked) => {
      seed = picked;
      writeSeedToUrl(picked);
    }),
  );
  show(main);
}

/** 10日間を通して遊ぶ。結果を決めるのはシミュレーションだけで、画面は記録を見せる */
function play(seed: number): void {
  let state = createGame(seed);

  const morning = (): void => {
    show(screen.root);
    screen.showMorning(publicMorning(state), (action) => {
      const { day } = state;
      state = playDay(state, action);
      screen.playDay(publicDay(state, day), {
        onCheck(member, tick) {
          const checked = checkMember(state, member, tick);
          state = checked.state;
          return { view: publicDay(state, day), report: checked.report };
        },
        onEvening() {
          const isFriday = day % BALANCE.daysPerWeek === 0;
          const label = isFriday ? '答え合わせへ' : `${weekdayOf(day + 1)}曜の朝へ`;
          screen.showEvening(publicDay(state, day), label, isFriday ? review : morning);
        },
      });
    });
  };

  /** 5日目と10日目の夕方のあと。ここで初めて実態を見せる */
  const review = (): void => {
    const first = reviewWeek(state, 1);
    if (state.day <= BALANCE.days) {
      show(reviewScreen(first, null, '第2週の月曜の朝へ', morning));
      return;
    }
    const second = reviewWeek(state, 2);
    const result = () =>
      show(
        resultScreen(seed, getResult(state), [first, second], {
          onSameFactory: () => play(seed),
          onOtherFactory: () => play(pickOtherSeed(seed)),
        }),
      );
    show(reviewScreen(second, first, '結果を見る', result));
  };

  morning();
}

showStart();
