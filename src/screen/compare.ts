// 同じ工場をもう一度遊んだときに、前回と何を変えて、どうなったかを並べる（SPEC.md 7.6）。
// 答え合わせの数字も含むので、朝、昼、夕方の画面からは使わない

import { TOTAL_CARDS } from '../sim/balance';
import type { DayLog, GameState } from '../sim/types';
import { reviewWeek, totalOf, type Burndown, type Week } from './review';
import { hoursLabel } from './review-words';
import { actionLabel, san, weekdayOf, weekName, weekOf } from './words';

/** 次に同じ工場を遊ぶときのために覚えておくもの */
export interface PlayRecord {
  /** 何期目か */
  term: number;
  burndown: Burndown;
  /** 日ごとの、手を加えたこと。何もしなければ空 */
  days: readonly (readonly string[])[];
  /** 週ごとの、見えなかった時間 */
  hidden: readonly number[];
}

/** 見比べる1行。differs は、前回と違うか */
export interface Row {
  label: string;
  before: string;
  now: string;
  differs: boolean;
}

export interface Comparison {
  /** 手を加えたこと。どちらかの回で何かをした日だけ */
  days: Row[];
  /** その結果 */
  results: Row[];
}

const touchesOf = ({ actions, check }: DayLog): string[] => [
  ...actions.flatMap((a) => actionLabel(a) ?? []),
  ...(check ? [`${san(check.member)}を近くで確かめた`] : []),
];

/** week の終わりまでの記録。結果に着いたら、次の回のために残す */
export function playRecord(state: GameState, week: Week): PlayRecord {
  const reviews = ([1, 2] as const).filter((w) => w <= week).map((w) => reviewWeek(state, w));
  return {
    term: state.term,
    burndown: reviews.at(-1)!.burndown,
    days: state.history.filter((d) => weekOf(d.day) <= week).map(touchesOf),
    hidden: reviews.map((r) => totalOf(r.hidden)),
  };
}

const row = (label: string, before: string, now: string): Row => ({
  label,
  before,
  now,
  differs: before !== now,
});

/** 今回ここまでに過ぎた日と週だけを、前回と並べる */
export function compare(now: PlayRecord, last: PlayRecord): Comparison {
  const say = (touches: readonly string[]) => touches.join('、') || '見守った';
  const days = now.days.flatMap((touches, i) =>
    touches.length || last.days[i]!.length
      ? [row(`${weekName(now.term, weekOf(i + 1))} ${weekdayOf(i + 1)}曜`, say(last.days[i]!), say(touches))]
      : [],
  );
  const cards = ({ burndown }: PlayRecord) =>
    `${burndown.cardsDone[now.days.length - 1]}/${TOTAL_CARDS}枚`;
  return {
    days,
    results: [
      ...now.hidden.map((hours, i) =>
        row(`${weekName(now.term, i + 1)}の見えなかった時間`, hoursLabel(last.hidden[i]!), hoursLabel(hours)),
      ),
      row('終わったカード', cards(last), cards(now)),
    ],
  };
}

/** 手の加え方がどれだけ違ったかを、ひとことで */
export function changeSentence({ days }: Comparison): string {
  const changed = days.filter((d) => d.differs).length;
  if (changed) return `手の加え方が違ったのは、${changed}日です`;
  return days.length ? '手の加え方は、前回と同じでした' : '前回も今回も、手を加えずに見守りました';
}
