// 見立ての手がかり（SPEC.md 7.5、7.6）。何を見て選んだかと、その週にその手がかりが誰を指していたか。
// 昼と夕方に見せたものだけから数える。本当の動きは、ここでは見ない

import { BALANCE, forEachMember, MEMBERS } from '../sim/balance';
import type { MemberId, Moment, Mood } from '../sim/types';
import { boardsAtEvening, isInPair, type PublicDay } from './public-day';
import { momentLabel, MOOD_NAME, weekdayOf } from './words';

/** 記録と見比べられる手がかり */
export const CLUES = ['footprints', 'card', 'face', 'helps'] as const;
export type Clue = (typeof CLUES)[number];
/** 選べる手がかり。unsure は、まだ判断できない */
export type ClueChoice = Clue | 'unsure';

export const CLUE_LABEL: Readonly<Record<ClueChoice, string>> = {
  footprints: '足あとが少なかった',
  card: '札の更新が古かった',
  face: '顔が気になった',
  helps: '助け合いが少なかった',
  unsure: 'まだ判断できない',
};

/** 金曜の夕方の見立て。どちらも、選ばなければ null */
export interface Guess {
  member: MemberId | null;
  clue: ClueChoice | null;
}

export const NO_GUESS: Guess = { member: null, clue: null };

/** 1人ぶんの、その週の手がかり */
export interface MemberClues {
  /** 場所の前を通った回数 */
  passes: number;
  /** 週の終わりに、いちばん新しい札が書かれた時刻。札がなければ null */
  updatedAt: Moment | null;
  /** 貼られた顔。saysOk は、その夕方の札が、どれも「順調」だったか */
  faces: { day: number; mood: Mood; saysOk: boolean }[];
  /** 始まった助け合いのうち、助けたか助けられた件数 */
  helps: number;
}

export interface WeekClues {
  /** 週の終わりに、かんばんがあったか */
  hasBoard: boolean;
  members: Record<MemberId, MemberClues>;
}

const isEarlier = (a: Moment, b: Moment) => a.day < b.day || (a.day === b.day && a.tick < b.tick);

/** その週の5日ぶんから、手がかりを数える */
export function weekClues(days: readonly PublicDay[]): WeekClues {
  const evenings = days.map(boardsAtEvening);
  const last = evenings.at(-1)!;
  const hours = days.flatMap((d) => d.hours);
  const helps = hours.flatMap((h) => h.events).filter((e) => e.type === 'went_to_help');
  const memberClues = (member: MemberId): MemberClues => {
    const written = last.flatMap(({ cards }) => (cards[member] ? [cards[member].updatedAt] : []));
    return {
      passes: hours.reduce((sum, h) => sum + h.people[member].passed.length, 0),
      updatedAt: written.length ? written.reduce((a, b) => (isEarlier(a, b) ? b : a)) : null,
      faces: days.flatMap(({ day, moods }, i) => {
        const mood = moods.days.find((d) => d.day === day)?.faces[member];
        const cards = evenings[i]!.flatMap((board) => board.cards[member] ?? []);
        const saysOk = cards.length > 0 && cards.every((c) => c.status === 'ok');
        return mood ? [{ day, mood, saysOk }] : [];
      }),
      helps: helps.filter((h) => isInPair(h, member)).length,
    };
  };
  return { hasBoard: last.length > 0, members: forEachMember(memberClues) };
}

const HEAVY: Readonly<Record<Mood, number>> = { good: 0, fair: 1, bad: 2 };

/** 顔が重かった日の数。「しんどい」は2日ぶんに数える */
const heavyFaces = ({ faces }: MemberClues) => faces.reduce((sum, { mood }) => sum + HEAVY[mood], 0);

/** 手がかりに、いちばん当てはまる人。並べば何人でも。当てはまる人がいなければ空 */
export function pointedBy({ hasBoard, members }: WeekClues, clue: Clue): MemberId[] {
  /** 大きいほど、よく当てはまる */
  const score = (m: MemberId): number => {
    const mine = members[m];
    if (clue === 'footprints') return -mine.passes;
    if (clue === 'helps') return -mine.helps;
    if (clue === 'face') return heavyFaces(mine);
    return mine.updatedAt ? -(mine.updatedAt.day * 100 + mine.updatedAt.tick) : 0;
  };
  if (clue === 'card' && !hasBoard) return [];
  const most = Math.max(...MEMBERS.map(score));
  if (clue === 'face' && most === 0) return [];
  return MEMBERS.filter((m) => score(m) === most);
}

/** 見比べる表に出すことば */
export function clueText({ hasBoard, members }: WeekClues, clue: Clue, member: MemberId): string {
  const { passes, updatedAt, faces, helps } = members[member];
  if (clue === 'footprints') return `${passes}回`;
  if (clue === 'helps') return `${helps}件`;
  if (clue === 'card') {
    if (!hasBoard) return 'かんばんなし';
    return updatedAt ? momentLabel(updatedAt) : '書かれていない';
  }
  const heavy = faces.filter(({ mood }) => mood !== 'good');
  // 出張の日は、顔を貼らない
  if (!heavy.length)
    return faces.length < BALANCE.daysPerWeek ? '貼った日は「いい調子」' : '毎日「いい調子」';
  const said = heavy.map(({ day, mood }) => `${weekdayOf(day)}「${MOOD_NAME[mood]}」`).join(' ');
  const quiet = heavy.filter(({ saysOk }) => saysOk).length;
  if (!quiet) return said;
  return quiet === heavy.length
    ? `${said}（札は「順調」）`
    : `${said}（うち${quiet}日は、札が「順調」）`;
}

/** 表の見出し */
export const CLUE_TITLE: Readonly<Record<Clue, string>> = {
  footprints: '場所の前を通った回数',
  card: '最後に札が書かれた時刻',
  face: '「いい調子」でなかった日',
  helps: '入った助け合い',
};
