import './style.css';
import { checkMember, createFactory, getResult, playDay } from './sim';
import { BALANCE, MEMBERS } from './sim/balance';
import { challengeCard } from './screen/briefing';
import { weekClues, type Guess } from './screen/clues';
import { playRecord, type PlayRecord } from './screen/compare';
import { el, primaryButton } from './screen/dom';
import { GameScreen } from './screen/game-screen';
import { publicDay, publicMorning } from './screen/public-day';
import { resultScreen } from './screen/result-screen';
import { reviewWeek, type Week } from './screen/review';
import { reviewScreen } from './screen/review-screen';
import { prepareSound } from './screen/sound';
import { weekdayOf } from './screen/words';

const app = document.querySelector<HTMLDivElement>('#app')!;
const screen = new GameScreen();
/** 工場の番号の範囲。研修で伝えやすいように、3けたまでにする */
const MAX_SEED = 999;

/** URL の ?seed= で指定した工場の番号。研修で、全員が同じ工場を遊ぶときに使う */
function seedFromUrl(): number | null {
  const text = new URLSearchParams(location.search).get('seed');
  const seed = Number(text);
  return text && Number.isInteger(seed) ? seed : null;
}

/** でたらめに選んだ工場の番号。except とは違うものにする */
function pickSeed(except?: number): number {
  const seeds = Array.from({ length: MAX_SEED }, (_, i) => i + 1).filter((s) => s !== except);
  return seeds[Math.floor(Math.random() * seeds.length)]!;
}

/** 画面を入れ替えて、上から見せる */
function show(node: HTMLElement): void {
  app.replaceChildren(node);
  scrollTo(0, 0);
}

/** 工場の課題を読んでから始める画面 */
function showStart(seed: number): void {
  const main = el('main', 'start');
  const start = primaryButton('月曜の朝から始める', () => {
    prepareSound();
    play(seed);
  });
  main.append(
    el('h1', '', '見えない工場（仮題）'),
    el(
      'p',
      '',
      `検査自動化プロジェクトの稼働開始まで、あと10日。メンバーは3つの部署から2人ずつの${MEMBERS.length}人、カードは1人${BALANCE.cardsPerMember}枚です。`,
    ),
    el(
      'p',
      '',
      `あなたは進行役です。作業も、命令もできません。できるのは、かんばんや朝会のような「場」を置くことだけです。1日の朝に、${BALANCE.morningLimit}つまで変えられます。`,
    ),
    challengeCard(createFactory(seed).factory.challenge),
    start,
    el('p', 'seed', `工場の番号：${seed}`),
  );
  show(main);
}

/**
 * 10日間を通して遊ぶ。結果を決めるのはシミュレーションだけで、画面は記録を見せる。
 * last は、すぐ前に同じ工場を遊んだときの記録。答え合わせにだけ渡す
 */
function play(seed: number, last: PlayRecord | null = null): void {
  let state = createFactory(seed);
  const { challenge } = state.factory;
  /** 週ごとの見立て */
  const guesses: Guess[] = [];

  const morning = (): void => {
    show(screen.root);
    screen.showMorning(publicMorning(state), (actions) => {
      const { day } = state;
      state = playDay(state, actions);
      screen.playDay(publicDay(state, day), {
        onCheck(member, tick) {
          const checked = checkMember(state, member, tick);
          state = checked.state;
          return { view: publicDay(state, day), report: checked.report };
        },
        onEvening() {
          const isFriday = day % BALANCE.daysPerWeek === 0;
          const label = isFriday ? '答え合わせへ' : `${weekdayOf(day + 1)}曜の朝へ`;
          screen.showEvening(publicDay(state, day), label, (guess) => {
            if (!isFriday) {
              morning();
              return;
            }
            guesses.push(guess);
            review();
          });
        },
      });
    });
  };

  /** 5日目と10日目の夕方のあと。ここで初めて実態を見せる */
  const review = (): void => {
    const first = reviewWeek(state, 1);
    const contextOf = (week: Week) => {
      const days = Array.from(
        { length: BALANCE.daysPerWeek },
        (_, i) => (week - 1) * BALANCE.daysPerWeek + i + 1,
      );
      return {
        challenge,
        guess: guesses[week - 1]!,
        clues: weekClues(days.map((day) => publicDay(state, day))),
        plays: last && { last, now: playRecord(state, week) },
      };
    };
    if (state.day <= BALANCE.days) {
      show(reviewScreen(first, contextOf(1), null, '第2週の月曜の朝へ', morning));
      return;
    }
    const second = reviewWeek(state, 2);
    const result = () =>
      show(
        resultScreen(seed, getResult(state), [first, second], { challenge, guesses }, {
          onSameFactory: () => play(seed, playRecord(state, 2)),
          // 課題が変わるので、はじめの画面から始める
          onOtherFactory: () => showStart(pickSeed(seed)),
        }),
      );
    show(reviewScreen(second, contextOf(2), first, '結果を見る', result));
  };

  morning();
}

// 番号を指定していなければ、開くたびに違う工場で始める
showStart(seedFromUrl() ?? pickSeed());
