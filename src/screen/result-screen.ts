// 結果の画面（SPEC.md 7.7）

import { TOTAL_CARDS } from '../sim/balance';
import type { GameResult } from '../sim/types';
import { barList } from './bars';
import { challengeWords } from './briefing';
import type { Guess } from './clues';
import { button, el, primaryButton } from './dom';
import { addHidden, longestCause, longestHidden, totalOf, type WeekReview } from './review';
import {
  CAUSE_LABEL,
  challengeSentence,
  hoursLabel,
  QUESTION,
  RANK_SENTENCE,
} from './review-words';
import { termTable, type TermRecord } from './terms';

export interface ResultHandlers {
  /** 同じ工場で、次の2週間へ進む */
  onContinue(): void;
  /** 同じ2週間を、はじめから遊び直す */
  onSameFactory(): void;
  onOtherFactory(): void;
}

export interface ResultContext {
  /** 1週目と2週目の見立て */
  guesses: readonly Guess[];
  /** これまでの期の記録。最後が、いま終えた期 */
  terms: readonly TermRecord[];
}

export function resultScreen(
  seed: number,
  result: GameResult,
  weeks: readonly [WeekReview, WeekReview],
  { guesses, terms }: ResultContext,
  { onContinue, onSameFactory, onOtherFactory }: ResultHandlers,
): HTMLElement {
  const { term, challenge, isSolved } = terms.at(-1)!;
  const root = el('main', 'result');
  const rank = el('div', 'rank');
  const letter = el('p', 'rank-letter', result.rank);
  letter.setAttribute('aria-label', `ランク${result.rank}`);
  const said = el('div');
  said.append(
    el('h1', '', `${term === 1 ? '' : `第${term}期、`}10日間の結果`),
    el('p', '', RANK_SENTENCE[result.rank]),
    el('p', 'seed', `工場の番号：${seed}`),
  );
  rank.append(letter, said);

  const task = el('section', isSolved ? 'task solved' : 'task');
  task.append(
    el('p', 'kicker', term === 1 ? 'この工場の課題' : `第${term}期の課題`),
    el('h2', '', `${challengeWords(challenge, term).title}　→　${isSolved ? '解決' : '残っています'}`),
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
  if (terms.length > 1) root.append(termTable(terms));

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

  const next = el('section', 'next-term');
  const buttons = el('div', 'buttons');
  buttons.append(
    primaryButton(`この工場で続ける（第${term + 1}期へ）`, onContinue),
    button(term === 1 ? '同じ工場でもう一度' : `第${term}期をもう一度`, onSameFactory),
    button('別の工場で', onOtherFactory),
  );
  const isLeft = result.cardsDone < TOTAL_CARDS;
  next.append(
    buttons,
    el(
      'p',
      'note',
      `続けると、人も、置いた場もそのままで、新しい2週間が始まります。何期でも続けられます。${isLeft ? '残ったカードは持ち越しません。' : ''}ページを閉じると、続きからは始められません`,
    ),
  );
  root.append(next);
  return root;
}
