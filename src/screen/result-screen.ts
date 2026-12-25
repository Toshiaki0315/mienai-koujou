// 結果の画面（SPEC.md 7.7）

import { TOTAL_CARDS } from '../sim/balance';
import type { ChallengeId, GameResult } from '../sim/types';
import { barList } from './bars';
import { CHALLENGE } from './briefing';
import type { Guess } from './clues';
import { button, el, primaryButton } from './dom';
import { addHidden, longestCause, longestHidden, totalOf, type WeekReview } from './review';
import {
  CAUSE_LABEL,
  challengeSentence,
  hoursLabel,
  QUESTION,
  RANK_SENTENCE,
  solvedChallenge,
} from './review-words';

export interface ResultHandlers {
  onSameFactory(): void;
  onOtherFactory(): void;
}

export interface ResultContext {
  challenge: ChallengeId;
  /** 1週目と2週目の見立て */
  guesses: readonly Guess[];
}

export function resultScreen(
  seed: number,
  result: GameResult,
  weeks: readonly [WeekReview, WeekReview],
  { challenge, guesses }: ResultContext,
  { onSameFactory, onOtherFactory }: ResultHandlers,
): HTMLElement {
  const root = el('main', 'result');
  const rank = el('div', 'rank');
  const letter = el('p', 'rank-letter', result.rank);
  letter.setAttribute('aria-label', `ランク${result.rank}`);
  const said = el('div');
  said.append(
    el('h1', '', '10日間の結果'),
    el('p', '', RANK_SENTENCE[result.rank]),
    el('p', 'seed', `工場の番号：${seed}`),
  );
  rank.append(letter, said);

  const isSolved = solvedChallenge(weeks[1], challenge);
  const task = el('section', isSolved ? 'task solved' : 'task');
  task.append(
    el('p', 'kicker', 'この工場の課題'),
    el('h2', '', `${CHALLENGE[challenge].title}　→　${isSolved ? '解決' : '残っています'}`),
    el('p', '', challengeSentence(weeks[1], challenge)),
  );
  const guessed = guesses.filter((g) => g.member).length;
  const hits = guesses.filter(
    ({ member }, i) => member && longestHidden(weeks[i]!).includes(member),
  ).length;
  if (guessed) task.append(el('p', 'note', `見立ては、${guessed}回のうち${hits}回当たりました`));

  const stats = el('div', 'stats');
  const stat = (label: string, body: HTMLElement, note: string) => {
    const node = el('section');
    node.append(el('h2', '', label), body, el('p', 'note', note));
    return node;
  };
  const hours = weeks.map((w) => totalOf(w.hidden));
  const change = el('div', 'hidden-hours');
  change.append(
    barList(
      hours.map((h, i) => ({ label: `第${i + 1}週`, hours: h, before: null })),
      Math.max(...hours),
    ),
  );
  stats.append(
    stat(
      '終わったカード',
      el('p', 'figure', `${result.cardsDone}枚`),
      `全部で${TOTAL_CARDS}枚`,
    ),
    stat(
      '自走度',
      el('p', 'figure', `${Math.round(result.selfRunRate * 100)}%`),
      '起きた困りごとのうち、あなたが何もしなかった日に、助け合いで解けた割合',
    ),
    stat('見えなかった時間', change, '解ける人が知らないまま過ぎた時間'),
  );
  root.append(rank, task, stats);

  const hidden = addHidden(weeks[0].hidden, weeks[1].hidden);
  const cause = longestCause(hidden);
  if (cause) {
    const take = el('section', 'take-home');
    take.append(
      el(
        'p',
        '',
        `見えなかった理由でいちばん長かったのは「${CAUSE_LABEL[cause]}」の${hoursLabel(hidden[cause])}でした。`,
      ),
      el('p', 'question', QUESTION[cause]),
    );
    root.append(take);
  }

  const buttons = el('div', 'buttons');
  buttons.append(
    primaryButton('同じ工場でもう一度', onSameFactory),
    button('別の工場で', onOtherFactory),
  );
  root.append(buttons);
  return root;
}
