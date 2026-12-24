// 結果の画面（SPEC.md 7.7）

import { BALANCE, MEMBERS } from '../sim/balance';
import type { GameResult } from '../sim/types';
import { barList } from './bars';
import { button, el } from './dom';
import { addHidden, longestCause, totalOf, type WeekReview } from './review';
import { CAUSE_LABEL, hoursLabel, QUESTION, RANK_SENTENCE } from './review-words';

export interface ResultHandlers {
  onSameFactory(): void;
  onOtherFactory(): void;
}

export function resultScreen(
  seed: number,
  result: GameResult,
  weeks: readonly [WeekReview, WeekReview],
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
      `全部で${MEMBERS.length * BALANCE.cardsPerMember}枚`,
    ),
    stat(
      '自走度',
      el('p', 'figure', `${Math.round(result.selfRunRate * 100)}%`),
      '起きた困りごとのうち、あなたが何もしなかった日に、助け合いで解けた割合',
    ),
    stat('見えなかった時間', change, '解ける人が知らないまま過ぎた時間'),
  );
  root.append(rank, stats);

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
  const same = button('同じ工場でもう一度', onSameFactory);
  same.className = 'primary';
  buttons.append(same, button('別の工場で', onOtherFactory));
  root.append(buttons);
  return root;
}
