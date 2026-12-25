// ふりかえりで、1人が話すこと（SPEC.md 4.6）。
// 話す中身は、本人が見たこと、聞いたこと、通った場所、待った時間だけで決める。
// ほかの人の実態も、どこに置けばよいかも、ここでは見ない

import { BALANCE, isSpotTool, MEMBERS, OWN_SPOT } from './balance';
import { isAway } from './factory';
import { chance, knows, type Hour } from './hour';
import { honestyAt } from './trust';
import type { ConcernId, MemberId, Moment, SimEvent, Voice, Wish } from './types';

const { retro: RULES } = BALANCE;

type Happened<T extends SimEvent['type'] = SimEvent['type']> = Extract<SimEvent, { type: T }> & {
  at: Moment;
};

/** 話す人と、その人が思い出せること */
interface Speaker {
  hour: Hour;
  me: MemberId;
  /** 声に出すのが苦にならない人か。欲しい場が、話す場になるか、書く場になるかが変わる */
  isTalkative: boolean;
  /** 初日からの出来事。本人が知りえたものだけを、それぞれの決まりで選ぶ */
  past: readonly Happened[];
}

/** 気になっていること1つ。wishes は、入れたい場を、思いつく順に並べたもの */
interface Concern {
  about?: MemberId;
  wishes: readonly Wish[];
}

const hourOf = ({ day, tick }: Moment) => day * BALANCE.ticksPerDay + tick;
const start = (...tools: Wish['tool'][]): Wish[] => tools.map((tool) => ({ tool, how: 'start' }));

/** 今日と、その前の何日か。古い話は持ち出さない */
const isRecent = ({ hour }: Speaker, at: Moment) => at.day > hour.now.day - RULES.lookBackDays;

const find = <T extends SimEvent['type']>({ past }: Speaker, type: T) =>
  past.filter((e): e is Happened<T> => e.type === type);

/** 困りごとを、人に伝える場があるか。どれも、見ればわかる */
function hasPlaceToTell({ hour }: Speaker): boolean {
  const { kanban, andon, standup, evening, chat } = hour.state.tools;
  return Boolean(kanban.length || andon.length || standup || evening || chat);
}

const wantsPlace = ({ isTalkative }: Speaker) =>
  isTalkative ? start('standup', 'kanban') : start('kanban', 'standup');

/** このところ、自分の困りごとに気づいた時刻 */
const myTroubles = (speaker: Speaker) =>
  find(speaker, 'noticed').filter((e) => e.owner === speaker.me && isRecent(speaker, e.at));

/** 歩いた時間に、前を通った場所。助け合いやふりかえりで歩かなかった時間は、数えない */
function recentWalks({ hour, me }: Speaker) {
  const { factory } = hour.state;
  const today = { day: hour.now.day, ticks: hour.ticks };
  return [...hour.history.slice(-1), today]
    .filter(({ day }) => !isAway({ day, factory }, me))
    .flatMap(({ ticks }) => ticks.filter((_, tick) => BALANCE.walkTicks.some((t) => t === tick)))
    .filter(
      ({ members, events }) =>
        members[me].activity !== 'help' && !events.some((e) => e.type === 'retro_held'),
    )
    .map(({ members }) => members[me].passed);
}

/** 気になっていること。上にあるものほど、先に話す */
const CONCERNS: Readonly<Record<ConcernId, (speaker: Speaker) => Concern | null>> = {
  /** 相手が出張していて、相談できない */
  apart({ hour: { state }, me }) {
    const about = MEMBERS.find(
      (other) =>
        isAway(state, other) &&
        state.blocks.some(
          (b) =>
            b.status === 'open' &&
            ((b.owner === me && b.noticed && b.needs === other) ||
              (b.owner === other && b.needs === me && knows(state, me, b))),
        ),
    );
    return about ? { about, wishes: start('chat') } : null;
  },

  /** ボードごとに違うことが書いてあって、迷った */
  boards_differ(speaker) {
    const isPuzzled = find(speaker, 'puzzled').some(
      (e) => e.member === speaker.me && isRecent(speaker, e.at),
    );
    return isPuzzled && speaker.hour.state.tools.kanban.length > 1
      ? { wishes: [{ tool: 'kanban', how: 'reduce' }] }
      : null;
  },

  /** 知らせに何度も手を止められた */
  noisy(speaker) {
    const { andon, chat } = speaker.hour.state.tools;
    const heard = find(speaker, 'learned').filter(
      (e) =>
        e.member === speaker.me && (e.by === 'andon' || e.by === 'chat') && isRecent(speaker, e.at),
    );
    if (andon.length + (chat ? 1 : 0) < 2 || heard.length < RULES.noisyTimes) return null;
    const fewer: Wish = { tool: andon.length ? 'andon' : 'chat', how: 'reduce' };
    return { wishes: [...start('standup', 'kanban'), fewer] };
  },

  /** かんばんの前を通らない */
  board_unseen(speaker) {
    const spots = speaker.hour.state.tools.kanban.map((b) => b.spot);
    const walks = recentWalks(speaker);
    const isOff =
      spots.length > 0 &&
      !spots.includes(OWN_SPOT[speaker.me]) &&
      walks.length >= RULES.walksToTell &&
      !walks.some((passed) => passed.some((spot) => spots.includes(spot)));
    return isOff ? { wishes: [{ tool: 'kanban', how: 'move' }] } : null;
  },

  /** 困ったのに、出す場がなかった */
  no_place: (speaker) =>
    !hasPlaceToTell(speaker) && myTroubles(speaker).length ? { wishes: wantsPlace(speaker) } : null,

  /** 困っているのに、言い出せなかった */
  silent(speaker) {
    const { hour, me } = speaker;
    const kept = hour.state.blocks.some(
      (b) =>
        b.owner === me &&
        b.noticed &&
        b.unsaid &&
        (b.status === 'open' || (b.solvedAt !== null && isRecent(speaker, b.solvedAt))),
    );
    return kept ? { wishes: start('kanban', 'chat') } : null;
  },

  /** 止まっていることに、自分でも気づくのが遅れた */
  unnoticed(speaker) {
    const isLate = myTroubles(speaker).some(({ blockId, at }) => {
      const { startedAt } = speaker.hour.state.blocks.find((b) => b.id === blockId)!;
      return hourOf(at) - hourOf(startedAt!) >= RULES.unnoticedHours;
    });
    return isLate ? { wishes: start('progress', 'standup') } : null;
  },

  /** 困ってから、助けが来るまで長かった */
  long_wait(speaker) {
    const ends = speaker.past.filter((e) => e.type === 'help_started' || e.type === 'solved');
    const isLong = myTroubles(speaker).some(({ blockId, at }) => {
      const end = ends.find((e) => e.blockId === blockId)?.at ?? speaker.hour.now;
      return hourOf(end) - hourOf(at) >= RULES.lateHours;
    });
    return isLong
      ? { wishes: [...wantsPlace(speaker), ...start(speaker.isTalkative ? 'andon' : 'chat')] }
      : null;
  },

  /** 助けに行って、相手が前から困っていたと知った */
  late_news(speaker) {
    const late = find(speaker, 'help_started').find(({ blockId, helper, at }) => {
      if (helper !== speaker.me || !isRecent(speaker, at)) return false;
      const noticed = find(speaker, 'noticed').find((e) => e.blockId === blockId);
      return noticed && hourOf(at) - hourOf(noticed.at) >= RULES.lateHours;
    });
    return late ? { about: late.owner, wishes: start('standup', 'kanban', 'evening') } : null;
  },

  /** 同じことを、いくつもの場に出している */
  busy({ hour: { state } }) {
    const { kanban, andon, standup, evening, chat } = state.tools;
    const kinds = [standup || evening, kanban.length, andon.length, chat].filter(Boolean).length;
    return kinds >= BALANCE.duplicate.from
      ? { wishes: [{ tool: chat ? 'chat' : 'andon', how: 'reduce' }] }
      : null;
  },

  /** 今日見た札が、古いままだった */
  board_stale({ hour, me }) {
    const old = hour.state.tools.kanban.flatMap(({ spot, cards }) =>
      hour.seen[me].filter(
        (s) => s.spot === spot && hour.now.day - cards[s.about]!.updatedAt.day >= RULES.staleDays,
      ),
    );
    return new Set(old.map((s) => s.about)).size >= RULES.staleCards
      ? { wishes: start('standup', 'evening') }
      : null;
  },

  /** ボードが何枚もあって、どこに書けばよいか迷う */
  many_boards: ({ hour }) =>
    hour.state.tools.kanban.length > 1 ? { wishes: [{ tool: 'kanban', how: 'reduce' }] } : null,

  /** ふだんのようすを書いておくボードがなく、ほかの人のことが席からはわからない */
  out_of_sight: (speaker) =>
    speaker.hour.state.tools.kanban.length ? null : { wishes: wantsPlace(speaker) },
};

const ORDER = Object.keys(CONCERNS) as ConcernId[];

/** まだない場か。もう始めているものを、入れたいとは言わない */
function isMissing({ hour }: Speaker, { tool, how }: Wish): boolean {
  if (how !== 'start') return true;
  const { tools } = hour.state;
  return isSpotTool(tool) ? tools[tool].length === 0 : !tools[tool];
}

/** その人が、いま話せること。入れたい場を思いつかないことは、話に出さない */
const voicesOf = (speaker: Speaker): Voice[] =>
  ORDER.flatMap((concern) => {
    const found = CONCERNS[concern](speaker);
    const wish = found?.wishes.find((w) => isMissing(speaker, w));
    return found && wish
      ? [{ member: speaker.me, concern, about: found.about ?? null, wish }]
      : [];
  });

/**
 * 集まった人のうち、1人の話を聞く。言い出せるかは、会議室で開く会と同じ確率で決まる。
 * 前のふりかえりで出た話より、まだ出ていない話を先に聞く。誰も気になることがなければ、そう話してもらう
 */
export function hearVoice(hour: Hour, present: readonly MemberId[]): Voice {
  const { state, rng, now } = hour;
  const past = [...hour.history, { day: now.day, ticks: hour.ticks }].flatMap(({ day, ticks }) =>
    ticks.flatMap(({ events }, tick) => events.map((e) => ({ ...e, at: { day, tick } }))),
  );
  const heard = new Set(past.flatMap((e) => (e.type === 'retro_held' ? [e.voice.concern] : [])));
  const speaking = present.filter((m) =>
    chance(rng, honestyAt('meeting', state.members[m].trust)),
  );
  const offers = speaking.flatMap((me) => {
    const isTalkative = BALANCE.openness[me] >= RULES.talkative;
    const voices = voicesOf({ hour, me, isTalkative, past });
    return voices.find((v) => !heard.has(v.concern)) ?? voices[0] ?? [];
  });
  const fresh = offers.filter((v) => !heard.has(v.concern));
  const pickOne = <T>(list: readonly T[]) => list[Math.floor(rng.next() * list.length)]!;
  if (offers.length) return pickOne(fresh.length ? fresh : offers);
  return { member: pickOne(present), concern: null, about: null, wish: null };
}
