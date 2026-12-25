// 続けて遊んだときの、期ごとの記録（SPEC.md 7.7）。1期は2週間

import { getResult } from '../sim';
import type { ChallengeId, GameResult, GameState } from '../sim/types';
import { challengeWords } from './briefing';
import { el } from './dom';
import { reviewWeek, totalOf } from './review';
import { hoursLabel, solvedChallenge } from './review-words';

export interface TermRecord {
  term: number;
  challenge: ChallengeId;
  isSolved: boolean;
  rank: GameResult['rank'];
  /** 2週間の、見えなかった時間 */
  hiddenHours: number;
}

export function termRecord(state: GameState): TermRecord {
  const { term, factory } = state;
  const weeks = [reviewWeek(state, 1), reviewWeek(state, 2)] as const;
  return {
    term,
    challenge: factory.challenge,
    isSolved: solvedChallenge(weeks[1], factory.challenge),
    rank: getResult(state).rank,
    hiddenHours: totalOf(weeks[0].hidden) + totalOf(weeks[1].hidden),
  };
}

/** これまでの期を、新しい順に並べた表 */
export function termTable(records: readonly TermRecord[]): HTMLElement {
  const node = el('section', 'terms');
  const table = el('table');
  const head = el('tr');
  head.append(
    ...['期', '工場の課題', 'ランク', '見えなかった時間'].map((text) => {
      const cell = el('th', '', text);
      cell.scope = 'col';
      return cell;
    }),
  );
  const rowOf = ({ term, challenge, isSolved, rank, hiddenHours }: TermRecord) => {
    const row = el('tr');
    const name = el('th', '', `第${term}期`);
    name.scope = 'row';
    const task = el('td', '', challengeWords(challenge, term).title);
    task.append(el('b', isSolved ? 'solved' : '', isSolved ? '解決' : '残った'));
    row.append(name, task, el('td', '', rank), el('td', '', hoursLabel(hiddenHours)));
    return row;
  };
  const [thead, tbody] = [el('thead'), el('tbody')];
  thead.append(head);
  tbody.append(...records.toReversed().map(rowOf));
  table.append(thead, tbody);
  node.append(el('h2', '', 'これまでの期'), table);
  return node;
}
