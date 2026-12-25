import './style.css';
import { checkMember, createFactory, getResult, playDay, startNextTerm } from './sim';
import { BALANCE, MEMBERS } from './sim/balance';
import type { GameState } from './sim/types';
import { challengeCard } from './screen/briefing';
import { weekClues, type Guess } from './screen/clues';
import { playRecord, type PlayRecord } from './screen/compare';
import { el, primaryButton } from './screen/dom';
import { GameScreen } from './screen/game-screen';
import { publicDay, publicMorning } from './screen/public-day';
import { resultScreen } from './screen/result-screen';
import { reviewWeek, type Week } from './screen/review';
import { reviewScreen } from './screen/review-screen';
import { pickSeed, seedIn } from './screen/seed';
import { prepareSound } from './screen/sound';
import { termRecord, type TermRecord } from './screen/weekly';
import { weekdayOf, weekName } from './screen/words';

const app = document.querySelector<HTMLDivElement>('#app')!;
const screen = new GameScreen();

/** 画面を入れ替えて、上から見せる */
function show(node: HTMLElement): void {
  app.replaceChildren(node);
  scrollTo(0, 0);
}

/** 工場の課題を読んでから始める画面 */
function showStart(seed: number): void {
  const state = createFactory(seed);
  const main = el('main', 'start');
  const start = primaryButton('月曜の朝から始める', () => {
    prepareSound();
    play(state);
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
    challengeCard(state.factory.challenge, state.term),
    start,
    el('p', 'seed', `工場の番号：${seed}`),
  );
  show(main);
}

/** 同じ工場で続けるときの、次の2週間が始まる前の画面。terms は、これまでの期の記録 */
function showNextTerm(state: GameState, terms: readonly TermRecord[]): void {
  const { seed, term, factory } = state;
  const main = el('main', 'start');
  const start = primaryButton('月曜の朝から始める', () => play(state, terms));
  main.append(
    el('h1', '', `第${term}期（${weekName(term, 1)}と${weekName(term, 2)}）が始まります`),
    el(
      'p',
      '',
      `次のラインの稼働開始まで、あと${BALANCE.days}日。同じ${MEMBERS.length}人に、新しいカードが${BALANCE.cardsPerMember}枚ずつ届きました。`,
    ),
    ...(factory.challenge === 'empty'
      ? []
      : [el('p', '', '前の期に置いた場は、そのまま残っています。でも、工場の様子は少し変わりました。')]),
    challengeCard(factory.challenge, term),
    start,
    el('p', 'seed', `工場の番号：${seed}`),
  );
  show(main);
}

/**
 * 1期の10日間を通して遊ぶ。結果を決めるのはシミュレーションだけで、画面は記録を見せる。
 * before は、これより前の期の記録。last は、すぐ前に同じ期を遊んだときの記録で、答え合わせにだけ渡す
 */
function play(
  start: GameState,
  before: readonly TermRecord[] = [],
  last: PlayRecord | null = null,
): void {
  let state = start;
  const { seed, term } = start;
  const { challenge } = start.factory;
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
      const lastWeek = before.at(-1)?.weeks[1] ?? null;
      show(reviewScreen(first, contextOf(1), lastWeek, `${weekName(term, 2)}の月曜の朝へ`, morning));
      return;
    }
    const second = reviewWeek(state, 2);
    const terms = [...before, termRecord(state)];
    const result = () =>
      show(
        resultScreen(seed, getResult(state), { guesses, terms }, {
          onContinue: () => showNextTerm(startNextTerm(state), terms),
          onSameFactory: () => play(start, before, playRecord(state, 2)),
          // 課題が変わるので、はじめの画面から始める
          onOtherFactory: () => showStart(pickSeed(seed)),
        }),
      );
    show(reviewScreen(second, contextOf(2), first, '結果を見る', result));
  };

  morning();
}

// 番号を指定していなければ、開くたびに違う工場で始める
showStart(seedIn(location.search) ?? pickSeed());
