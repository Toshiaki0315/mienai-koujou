// 答え合わせと結果に出すことば（SPEC.md 5章、7.6、7.7）。
// 誰かを責めないように、主語はできるだけ、人ではなく場や情報にする。

import type { Activity, GameResult, Moment, OverheadKind } from '../sim/types';
import { BALANCE, MEMBERS } from '../sim/balance';
import { planAt, type Burndown, type Cause, type Gap, type Reason, type Trouble, type Week } from './review';
import { CLOCK_HOURS, hourLabel, san, weekdayOf, weekOf } from './words';

export const ACTIVITY_LABEL: Readonly<Record<Activity, string>> = {
  work: '作業',
  stuck: '止まり',
  help: '助け合い',
  done: '完了',
};

export const CAUSE_LABEL: Readonly<Record<Cause, string>> = {
  no_place: '伝える場がなかった',
  unnoticed: '本人もまだ気づいていなかった',
  ignored: '知らせが埋もれていた',
  confused: 'ボードごとに内容が違っていた',
  elsewhere: '別のボードにだけ書いてあった',
  stale: 'ボードの更新や、見る習慣が止まっていた',
  no_chance: '伝わる機会がまだなかった',
  unsaid: '順調に見えていた',
};

export const OVERHEAD_LABEL: Readonly<Record<OverheadKind, string>> = {
  standup: '朝会',
  evening: '夕会',
  retro: 'ふりかえり',
  gather: '会の場所まで集まる',
  kanban: 'ボードの更新',
  confusion: 'ボードの食い違いを確かめる',
  duplicate: '同じことを二重に書く',
  andon: 'あんどんで手が止まる',
  chat: 'チャットを追う',
  progress: '進み具合表を付ける',
  move: '動かした場を探す',
  check: '近くで確かめる',
};

/** 5章の表のことば */
export function reasonSentence({ cause, onBoard }: Reason): string {
  switch (cause) {
    case 'no_place':
      return '伝える場がありませんでした';
    case 'unnoticed':
      return '本人も、まだ気づいていませんでした';
    case 'ignored':
      return '知らせは出ていましたが、埋もれていました';
    case 'confused':
      return 'ボードごとに書いてあることが違い、どちらが本当かわかりませんでした';
    case 'elsewhere':
      return '書いてありましたが、解ける人が見たのは別のボードでした';
    case 'stale':
      return onBoard ? 'ボードを見る習慣が薄れていました' : 'ボードの更新が止まっていました';
    case 'no_chance':
      return onBoard
        ? '書いてありましたが、解ける人が前を通っていません'
        : 'まだ伝える機会がありませんでした';
    case 'unsaid':
      return '順調に見えていました。言い出しにくかったようです';
  }
}

/** 「水曜11時」。前の週のことなら「先週の金曜16時」 */
export function sinceLabel({ day, tick }: Moment, week: Week): string {
  const past = weekOf(day) < week ? '先週の' : '';
  return `${past}${weekdayOf(day)}曜${CLOCK_HOURS[tick]}時`;
}

export const gapSentence = ({ since, member, reason }: Pick<Gap, 'since' | 'member' | 'reason'>, week: Week) =>
  `${sinceLabel(since, week)}から${san(member)}は止まっていました。${reasonSentence(reason)}`;

/** 0.25時間きざみの値を、そのままの細かさで書く */
export const hoursLabel = (hours: number) => `${Number(hours.toFixed(2))}時間`;

/** 残りの仕事。少しでも残っていれば、0とは書かない */
const wholeHours = (hours: number) => (hours > 0 ? Math.max(1, Math.round(hours)) : 0);
export const workLabel = (hours: number) => `${wholeHours(hours)}時間ぶん`;

/** 1人あたり1時間までの差は、予定どおりとみなす */
const ON_PACE_HOURS = MEMBERS.length;

/** 予定と比べた、残りの仕事の様子 */
export function paceSentence({ total, left, cardsDone }: Burndown): string {
  const now = left.at(-1)!;
  if (now <= 0) return '仕事は、すべて終わりました';
  if (cardsDone.length === BALANCE.days) return `金曜の夕方に、${workLabel(now)}の仕事が残りました`;
  const late = wholeHours(now) - wholeHours(planAt(total, cardsDone.length * BALANCE.ticksPerDay));
  if (Math.abs(late) <= ON_PACE_HOURS) return '金曜の夕方で、ほぼ予定どおりに進んでいました';
  return late > 0
    ? `金曜の夕方で、予定より${late}時間ぶん遅れていました`
    : `金曜の夕方で、予定より${-late}時間ぶん先に進んでいました`;
}

/** すべて終わった時刻。「木曜15時台」 */
const finishLabel = (left: readonly number[]) => {
  const hour = left.findIndex((v) => v <= 0) - 1;
  const day = Math.floor(hour / BALANCE.ticksPerDay) + 1;
  return `${weekdayOf(day)}曜${hourLabel(hour % BALANCE.ticksPerDay)}`;
};

/** 同じ工場なので、小さな差も変え方の違いとして数で出す。1時間までは同じとみなす */
const SAME_HOURS = 1;

/** 前回同じ工場を遊んだときと、同じ日の夕方どうしで比べた様子 */
export function lastTimeSentence({ left, cardsDone }: Burndown, last: Burndown): string {
  const now = left.at(-1)!;
  const then = last.left[left.length - 1]!;
  const more = wholeHours(now) - wholeHours(then);
  const isSame = Math.abs(more) <= SAME_HOURS;
  if (cardsDone.length < BALANCE.days) {
    if (isSame) return '前回の同じころと、ほぼ同じ進み方でした';
    return `前回の同じころより、${Math.abs(more)}時間ぶん${more > 0 ? '遅れて' : '先に進んで'}いました`;
  }
  if (now <= 0 && then <= 0) {
    const [today, before] = [finishLabel(left), finishLabel(last.left)];
    return today === before
      ? `前回と同じ、${today}に終わりました`
      : `前回は${before}に、今回は${today}に終わりました`;
  }
  if (now <= 0) return `前回は、${workLabel(then)}の仕事が残っていました`;
  if (then <= 0) return '前回は、すべて終わっていました';
  if (isSame) return '前回も、ほぼ同じだけ残っていました';
  return `前回より、${Math.abs(more)}時間ぶん${more > 0 ? '多く' : '少なく'}なりました`;
}

export const END_LABEL: Readonly<Record<Trouble['end'], string>> = {
  help: '助け合いで解けた',
  alone: '自力で解けた',
  open: 'まだ解けていない',
};

export const RANK_SENTENCE: Readonly<Record<GameResult['rank'], string>> = {
  S: '稼働開始に間に合いました。第2週は、場に手を加えなくても、チームで進んでいました。',
  A: '稼働開始に間に合いました。見守った日にも、助け合いが続いていました。',
  B: '稼働開始に間に合いました。',
  C: '稼働開始まで、あと少しでした。',
  D: '稼働開始には、まだ遠いところで10日間が終わりました。',
};

/** 現場に持ち帰る問い（SPEC.md 7.7） */
export const QUESTION: Readonly<Record<Cause, string>> = {
  no_place: 'あなたの現場で、困りごとを出せる場はどこですか',
  unnoticed: '「順調です」の前に、進み具合を確かめる機会はありますか',
  ignored: '鳴っても、誰も顔を上げなくなった知らせはありませんか',
  confused: '同じことが、場所によって違って書かれていませんか',
  elsewhere: '1か所を見れば、今の困りごとがすべてわかるようになっていますか',
  no_chance: 'そのボードの前を、必要な人は毎日通っていますか',
  stale: '最後にいつ更新されたかわからないボードはありませんか',
  unsaid: '悪い知らせを出した人に、最初にどんな声をかけていますか',
};
