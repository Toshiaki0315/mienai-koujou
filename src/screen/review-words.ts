// 答え合わせと結果に出すことば（SPEC.md 5章、7.6、7.7）。
// 誰かを責めないように、主語はできるだけ、人ではなく場や情報にする。

import type { Activity, ChallengeId, GameResult, MemberId, Moment, OverheadKind } from '../sim/types';
import { BALANCE, MEMBERS } from '../sim/balance';
import { CLUE_LABEL, pointedBy, type Guess, type WeekClues } from './clues';
import {
  goalsOf,
  longestHidden,
  planAt,
  type Burndown,
  type Cause,
  type Gap,
  type Goal,
  type Reason,
  type Trouble,
  type Week,
  type WeekReview,
} from './review';
import { CLOCK_HOURS, hourLabel, san, weekdayOf, weekName, weekOf } from './words';

export const ACTIVITY_LABEL: Readonly<Record<Activity, string>> = {
  work: '作業',
  stuck: '止まり',
  help: '助け合い',
  done: '完了',
};

export const CAUSE_LABEL: Readonly<Record<Cause, string>> = {
  no_place: '伝える場がなかった',
  unnoticed: '本人もまだ気づいていなかった',
  unheard: 'あんどんの音が、届いていなかった',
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
    case 'unheard':
      return 'あんどんは鳴りましたが、解ける人のいる所までは聞こえませんでした';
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

/** 見立ての答え。guess は選んだ人。選んでいなければ null */
export function guessSentence(review: WeekReview, guess: MemberId | null): string {
  const longest = longestHidden(review);
  if (!longest.length) return '今週は、困りごとがすべて、解ける人に見えていました';
  const most = hoursLabel(review.hiddenOf[longest[0]!]);
  // 6人が並んだら、名前を並べても手がかりにならない
  if (longest.length === MEMBERS.length)
    return `${guess ? '誰を選んでも当たりです。' : ''}${longest.length}人の困りごとが、どれも${most}見えていませんでした`;
  const names = longest.map(san).join('、');
  const each = longest.length > 1 ? `どれも${most}` : most;
  if (!guess) return `いちばん長く見えていなかったのは、${names}の困りごとで、${each}でした`;
  if (longest.includes(guess))
    return `当たりです。${san(guess)}の困りごとは、${most}見えていませんでした`;
  const mine = review.hiddenOf[guess];
  const seen = mine ? `${hoursLabel(mine)}見えていませんでした` : 'すべて見えていました';
  return `${san(guess)}の困りごとは、${seen}。いちばん長かったのは、${names}の${most}です`;
}

/**
 * 選んだ手がかりが、その週は誰を指していたか。当たり外れとは別に、根拠のほうを振り返る。
 * 手がかりを選んでいなければ空
 */
export function clueSentence(clues: WeekClues, { clue }: Guess, longest: readonly MemberId[]): string {
  if (!clue) return '';
  const chosen = `「${CLUE_LABEL[clue]}」`;
  if (clue === 'unsure') return `${chosen}を選びました。今週の手がかりを、下で見比べられます`;
  const pointed = pointedBy(clues, clue);
  if (clue === 'card' && !pointed.length)
    return `手がかりは${chosen}。金曜の夕方に、かんばんはありませんでした`;
  if (!pointed.length) return `手がかりは${chosen}。今週は、当てはまる人がいませんでした`;
  if (pointed.length === MEMBERS.length)
    return `手がかりは${chosen}。今週は、${pointed.length}人とも同じで、差がありませんでした`;
  const who = `手がかりは${chosen}。いちばん当てはまっていたのは、${pointed.map(san).join('、')}`;
  if (!longest.length) return `${who}でした`;
  return pointed.some((m) => longest.includes(m))
    ? `${who}で、実際に長かった人を指していました`
    : `${who}で、実際に長かった人とは違いました。1つの手がかりだけでは、わからない週もあります`;
}

const GOAL_LABEL: Readonly<Record<Goal['kind'], string>> = {
  hidden: '見えなかった時間',
  andon: 'あんどんで手が止まった時間',
};

const isSolved = (goals: readonly Goal[]) => goals.every((g) => g.met);

/** 課題が、第2週までに解決したか */
export const solvedChallenge = (second: WeekReview, challenge: ChallengeId): boolean =>
  isSolved(goalsOf(second, challenge));

/** 課題の、いまの様子。解決したかは、第2週で決まる */
export function challengeSentence(review: WeekReview, challenge: ChallengeId): string {
  const goals = goalsOf(review, challenge);
  const measured = goals
    .map((g) => `${GOAL_LABEL[g.kind]}は${hoursLabel(g.hours)}（めやすは${g.limit}時間以下）`)
    .join('、');
  const lastWeek = weekName(review.term, 2);
  if (review.week === 2)
    return `${lastWeek}の${measured}。${isSolved(goals) ? '課題は、解決しました' : '課題は、まだ残っています'}`;
  return `${weekName(review.term, 1)}の${measured}。${isSolved(goals) ? `この調子を、${lastWeek}も続けられれば解決です` : `${lastWeek}に、めやすまで減らせれば解決です`}`;
}

export const END_LABEL: Readonly<Record<Trouble['end'], string>> = {
  help: '助け合いで解けた',
  alone: '自力で解けた',
  open: 'まだ解けていない',
};

export const RANK_SENTENCE: Readonly<Record<GameResult['rank'], (term: number) => string>> = {
  S: (term) =>
    `稼働開始に間に合いました。${weekName(term, 2)}は、ほとんど手を加えなくても、チームで進んでいました。`,
  A: () => '稼働開始に間に合いました。見守った日にも、助け合いが続いていました。',
  B: () => '稼働開始に間に合いました。',
  C: () => '稼働開始まで、あと少しでした。',
  D: () => '稼働開始には、まだ遠いところで10日間が終わりました。',
};

/** 現場に持ち帰る問い（SPEC.md 7.7） */
export const QUESTION: Readonly<Record<Cause, string>> = {
  no_place: 'あなたの現場で、困りごとを出せる場はどこですか',
  unnoticed: '「順調です」の前に、進み具合を確かめる機会はありますか',
  unheard: 'その知らせは、助けられる人のいる所まで届いていますか',
  ignored: '鳴っても、誰も顔を上げなくなった知らせはありませんか',
  confused: '同じことが、場所によって違って書かれていませんか',
  elsewhere: '1か所を見れば、今の困りごとがすべてわかるようになっていますか',
  no_chance: 'そのボードの前を、必要な人は毎日通っていますか',
  stale: '最後にいつ更新されたかわからないボードはありませんか',
  unsaid: '悪い知らせを出した人に、最初にどんな声をかけていますか',
};
