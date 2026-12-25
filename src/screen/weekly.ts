// 続けて遊んだときに、前の週と比べてどれだけ良くなったか（SPEC.md 7.6、7.7）。
// 困りごとの数は週によって違うので、合計ではなく、1件あたりの見えなかった時間で比べる

import { getResult } from '../sim';
import type { ChallengeId, GameResult, GameState } from '../sim/types';
import { challengeWords } from './briefing';
import { el } from './dom';
import { reviewWeek, totalOf, type WeekReview } from './review';
import { hoursLabel, solvedChallenge } from './review-words';
import { weekName } from './words';

/** 1期ぶんの記録。次の期でも、前の週と比べられるように残す */
export interface TermRecord {
  term: number;
  challenge: ChallengeId;
  isSolved: boolean;
  rank: GameResult['rank'];
  weeks: readonly [WeekReview, WeekReview];
}

export function termRecord(state: GameState): TermRecord {
  const { term, factory } = state;
  const weeks = [reviewWeek(state, 1), reviewWeek(state, 2)] as const;
  return {
    term,
    challenge: factory.challenge,
    isSolved: solvedChallenge(weeks[1], factory.challenge),
    rank: getResult(state).rank,
    weeks,
  };
}

/** 困りごと1件あたりの、見えなかった時間。0.1時間までに丸める。困りごとがなければ null */
export function hiddenPerTrouble({ hidden, troubles }: Pick<WeekReview, 'hidden' | 'troubles'>): number | null {
  return troubles.length ? Math.round((totalOf(hidden) / troubles.length) * 10) / 10 : null;
}

/** 前の週からの増え減り。「0.4時間減（20%）」 */
export function changeLabel(before: number, now: number, unit = '時間'): string {
  const change = Number((now - before).toFixed(2));
  if (!change) return '同じ';
  const size = `${Math.abs(change)}${unit}${change < 0 ? '減' : '増'}`;
  const percent = percentOf(before, now);
  return percent === null ? size : `${size}（${percent}%）`;
}

/** 率を添えるのは、前の週がこの時間（件数なら、この件数）以上のとき。0.3時間が0.1時間になっただけで、67%と読ませないため */
const RATE_FROM = 1;
/** これを超える率は言わない。2500%と言われても、どれだけのことかわからないため */
const RATE_UP_TO = 200;

/** 増え減りの率。言わないほうがよければ null */
function percentOf(before: number, now: number): number | null {
  if (before < RATE_FROM) return null;
  const percent = Math.round((Math.abs(now - before) / before) * 100);
  return percent > RATE_UP_TO ? null : percent;
}

/** 減ったときも増えたときも、同じように率を言う */
function verdict(before: number, now: number): string {
  const [moved, name] = now < before ? ['減りました', '改善'] : ['増えました', '増加'];
  const percent = percentOf(before, now);
  return percent === null ? moved : `${moved}。${percent}%の${name}です`;
}

/** どれだけ良くなったかを、ひとことで */
export function improvementSentence(before: WeekReview, now: WeekReview): string {
  const [then, today] = [hiddenPerTrouble(before), hiddenPerTrouble(now)];
  if (today === null) return '今週は、困りごとが起きませんでした';
  const what = '困りごと1件あたりの、見えなかった時間は';
  if (then === null) return `${what}${hoursLabel(today)}でした。先週は、困りごとが起きませんでした`;
  if (then === today) return `${what}、先週と同じ${hoursLabel(today)}でした`;
  const moved = `${what}、先週の${hoursLabel(then)}から${hoursLabel(today)}に${verdict(then, today)}`;
  // 期の始まりは、課題が新しく起きるので、増えやすい
  return today > then && now.week === 1 ? `${moved}。新しい課題が起きた週です` : moved;
}

/** 答え合わせに出す、先週と今週の見比べ */
export function weekChange(before: WeekReview, now: WeekReview): HTMLElement {
  const node = el('section', 'week-change');
  const table = el('table');
  const lineOf = (cells: readonly string[], tag: 'th' | 'td') => {
    const row = el('tr');
    const [name, ...rest] = cells;
    const head = el('th', '', name);
    head.scope = tag === 'th' ? 'col' : 'row';
    row.append(
      head,
      ...rest.map((text) => {
        const cell = el(tag, '', text);
        if (tag === 'th') (cell as HTMLTableCellElement).scope = 'col';
        return cell;
      }),
    );
    return row;
  };
  const hoursRow = (label: string, then: number, today: number) =>
    lineOf([label, hoursLabel(then), hoursLabel(today), changeLabel(then, today)], 'td');
  const [each, eachNow] = [hiddenPerTrouble(before), hiddenPerTrouble(now)];
  const [count, countNow] = [before.troubles.length, now.troubles.length];
  const [thead, tbody] = [el('thead'), el('tbody')];
  const head = lineOf(['', '先週', '今週', '変化'], 'th');
  // 狭い画面でも、週の番号の途中では折り返さない
  [before, now].forEach(({ term, week }, i) =>
    head.children[i + 1]!.append(el('span', 'week-number', `（${weekName(term, week)}）`)),
  );
  thead.append(head);
  tbody.append(
    ...(each !== null && eachNow !== null
      ? [hoursRow('1件あたりの見えなかった時間', each, eachNow)]
      : []),
    hoursRow('見えなかった時間の合計', totalOf(before.hidden), totalOf(now.hidden)),
    lineOf(['困りごとの数', `${count}件`, `${countNow}件`, changeLabel(count, countNow, '件')], 'td'),
    hoursRow('場に使った時間', totalOf(before.overhead), totalOf(now.overhead)),
  );
  table.append(thead, tbody);
  node.append(
    el('h2', '', '先週からの変化'),
    el('p', '', improvementSentence(before, now)),
    table,
    el(
      'p',
      'note',
      `困りごとの数は週によって違うので、1件あたりの時間で比べます${now.week === 1 ? `。${weekName(before.term, before.week)}は前の期の最後の週で、${weekName(now.term, now.week)}からは、仕事も課題も新しくなっています` : ''}`,
    ),
  );
  return node;
}

/** 続けて見せる週の数。これより前は、押すと開く */
const RECENT_WEEKS = 8;

/** 初めの週からの移り変わりを、ひとことで */
export function journeySentence(weeks: readonly WeekReview[]): string {
  const [first, last] = [weeks[0]!, weeks.at(-1)!];
  const [then, today] = [hiddenPerTrouble(first), hiddenPerTrouble(last)];
  if (then === null || today === null) return '';
  const names = `${weekName(first.term, first.week)}の${hoursLabel(then)}から、${weekName(last.term, last.week)}は${hoursLabel(today)}`;
  if (then === today) return `${names}で、同じでした`;
  return `${names}に${verdict(then, today)}`;
}

/** 結果に出す、週ごとの移り変わり。新しい順 */
export function weekLog(terms: readonly TermRecord[]): HTMLElement {
  const weeks = terms.flatMap((t) => t.weeks);
  const max = Math.max(...weeks.map((w) => hiddenPerTrouble(w) ?? 0));
  const items = terms.flatMap(({ term, challenge, isSolved, rank, weeks: pair }) =>
    pair.map((review) => {
      const at = (term - 1) * pair.length + review.week - 1;
      const [now, before] = [hiddenPerTrouble(review), at ? hiddenPerTrouble(weeks[at - 1]!) : null];
      const item = el('li');
      const bar = el('div', 'hours');
      bar.style.setProperty('--length', String(max > 0 ? (now ?? 0) / max : 0));
      bar.append(el('i'), el('span', 'value', now === null ? '困りごとなし' : hoursLabel(now)));
      const isBetter = now !== null && before !== null && now < before;
      const change = el('span', isBetter ? 'change better' : 'change');
      if (now !== null && before !== null) change.append(`先週から ${changeLabel(before, now)}`);
      const { title } = challengeWords(challenge, term);
      const event =
        review.week === 1
          ? term === 1
            ? `課題「${title}」を抱えて始まった週`
            : `第${term}期の始まり。課題「${title}」が起きた週`
          : `課題は${isSolved ? '解決' : '残った'}　ランク${rank}`;
      item.append(el('b', '', weekName(term, review.week)), bar, change, el('p', 'note', event));
      return item;
    }),
  );
  items.reverse();

  const listOf = (rows: readonly HTMLElement[]) => {
    const list = el('ol', 'hidden-hours');
    list.append(...rows);
    return list;
  };
  const node = el('section', 'week-log');
  node.append(
    el('h2', '', '週ごとの移り変わり'),
    el('p', '', `困りごと1件あたりの、見えなかった時間。${journeySentence(weeks)}`),
    listOf(items.slice(0, RECENT_WEEKS)),
    el(
      'p',
      'note',
      '期の始まりの週は、前の期の最後の週と比べています。仕事も課題も新しくなるので、増えやすい週です',
    ),
  );
  const older = items.slice(RECENT_WEEKS);
  if (older.length) {
    const more = el('details');
    more.append(el('summary', '', `それより前の${older.length}週を見る`), listOf(older));
    node.append(more);
  }
  return node;
}
