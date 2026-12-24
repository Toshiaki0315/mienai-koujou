// 答え合わせと結果に出すことば（SPEC.md 5章、7.6、7.7）。
// 誰かを責めないように、主語はできるだけ、人ではなく場や情報にする。

import type { Activity, GameResult, Moment, OverheadKind } from '../sim/types';
import { BALANCE } from '../sim/balance';
import type { Cause, Gap, Reason, Trouble, Week } from './review';
import { CLOCK_HOURS, san, weekdayOf } from './words';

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

const weekOf = (day: number) => Math.ceil(day / BALANCE.daysPerWeek);

/** 「水曜11時」。前の週のことなら「先週の金曜16時」 */
export function sinceLabel({ day, tick }: Moment, week: Week): string {
  const past = weekOf(day) < week ? '先週の' : '';
  return `${past}${weekdayOf(day)}曜${CLOCK_HOURS[tick]}時`;
}

export const gapSentence = ({ since, member, reason }: Pick<Gap, 'since' | 'member' | 'reason'>, week: Week) =>
  `${sinceLabel(since, week)}から${san(member)}は止まっていました。${reasonSentence(reason)}`;

/** 0.25時間きざみの値を、そのままの細かさで書く */
export const hoursLabel = (hours: number) => `${Number(hours.toFixed(2))}時間`;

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
  no_chance: 'そのボードの前を、必要な人は毎日通っていますか',
  stale: '最後にいつ更新されたかわからないボードはありませんか',
  unsaid: '悪い知らせを出した人に、最初にどんな声をかけていますか',
};
