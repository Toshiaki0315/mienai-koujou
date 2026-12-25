// ふりかえりで、全員で考えること（SPEC.md 4.6）。
// 1人ずつの意見は、本人が見たこと、聞いたこと、通った場所、待った時間だけで決める。
// ほかの人の実態も、どこに置けばよいかも、ここでは見ない。
// 人から聞いたことや、見たときの札の様子は、そのときの記録（help_started、seen）から取る

import { BALANCE, isHeardByAll, isSpotTool, MEMBERS, OWN_SPOT } from './balance';
import { isAway } from './factory';
import { chance, type Hour } from './hour';
import { honestyAt } from './trust';
import type { ConcernId, MemberId, Moment, RetroNote, SimEvent, Wish } from './types';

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

/** 気になっていること1つ。wishes は、入れたい場を、思いつく順に並べたもの。もうある場は、あとで除く */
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

/** 自分の困りごとで、from から、助けが来るか解けるまで待った時間。まだなら、今まで */
function waitedSince({ past, hour }: Speaker, blockId: string, from: Moment): number {
  const end = past.find(
    (e) =>
      (e.type === 'help_started' || e.type === 'solved') &&
      e.blockId === blockId &&
      hourOf(e.at) >= hourOf(from),
  );
  return hourOf(end?.at ?? hour.now) - hourOf(from);
}

/** 歩いた時間に、前を通った場所と、その日。助け合いやふりかえりで歩かなかった時間は、数えない */
function recentWalks({ hour, me }: Speaker) {
  const { factory } = hour.state;
  const today = { day: hour.now.day, ticks: hour.ticks };
  return [...hour.history.slice(-1), today]
    .filter(({ day }) => !isAway({ day, factory }, me))
    .flatMap(({ day, ticks }) =>
      ticks
        .filter((_, tick) => BALANCE.walkTicks.some((t) => t === tick))
        .filter(
          ({ members, events }) =>
            members[me].activity !== 'help' && !events.some((e) => e.type === 'retro_held'),
        )
        .map(({ members }) => ({ day, passed: members[me].passed })),
    );
}

/** 気になっていること。上にあるものほど、先に話す */
const CONCERNS: Readonly<Record<ConcernId, (speaker: Speaker) => Concern | null>> = {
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
    const stops = [...find(speaker, 'andon_rung'), ...find(speaker, 'chat_posted')].filter(
      (e) => e.interrupted.includes(speaker.me) && isRecent(speaker, e.at),
    );
    if (andon.length + (chat ? 1 : 0) < 2 || stops.length < RULES.noisyTimes) return null;
    const fewer: Wish = { tool: andon.length ? 'andon' : 'chat', how: 'reduce' };
    return { wishes: [...start('standup', 'kanban'), fewer] };
  },

  /**
   * 歩くときに、かんばんの前を通らない。まだそこになかった日に歩いた分は、数えない。
   * 会で集まったときに見ていても、そのあとに書かれたことには気づけないので、会は数えない
   */
  board_unseen(speaker) {
    const { kanban } = speaker.hour.state.tools;
    const walks = recentWalks(speaker).flatMap(({ day, passed }) => {
      const there = kanban.filter((b) => b.placedOn <= day);
      return there.length ? [there.some((b) => passed.includes(b.spot))] : [];
    });
    const isOff =
      !kanban.some((b) => b.spot === OWN_SPOT[speaker.me]) &&
      walks.length >= RULES.walksToTell &&
      !walks.includes(true);
    return isOff ? { wishes: [{ tool: 'kanban', how: 'move' }] } : null;
  },

  /**
   * 部署の中か会議室のあんどんを鳴らしたのに、聞きたい相手が顔を上げず、助けも長く来なかった。
   * 灯りを見て早く来てくれたなら、届いたと感じる。顔は上げたのに来られなかったなら、届かなかったのではない。
   * 全員に聞こえるあんどんがあるか、鳴らしたものをもう動かしたなら、言わない
   */
  andon_unheard(speaker) {
    const { blocks, tools } = speaker.hour.state;
    const spots = tools.andon.map((a) => a.spot);
    const isUnheard = find(speaker, 'andon_rung').some(
      ({ owner, blockId, spot, interrupted, at }) =>
        owner === speaker.me &&
        isRecent(speaker, at) &&
        spots.includes(spot) &&
        // 誰に聞きたいかは、困っている本人が知っている
        !interrupted.includes(blocks.find((b) => b.id === blockId)!.needs) &&
        waitedSince(speaker, blockId, at) >= RULES.lateHours,
    );
    return isUnheard && !spots.some(isHeardByAll)
      ? { wishes: [{ tool: 'andon', how: 'move' }] }
      : null;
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
    const isLong = myTroubles(speaker).some(
      ({ blockId, at }) => waitedSince(speaker, blockId, at) >= RULES.lateHours,
    );
    return isLong
      ? { wishes: [...wantsPlace(speaker), ...start(speaker.isTalkative ? 'andon' : 'chat')] }
      : null;
  },

  /** 助けに行って、相手から、前から困っていたと聞いた */
  late_news(speaker) {
    const late = find(speaker, 'help_started').find(
      ({ helper, at, troubledSince }) =>
        helper === speaker.me &&
        isRecent(speaker, at) &&
        hourOf(at) - hourOf(troubledSince) >= RULES.lateHours,
    );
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

  /** 今日見た札が、古いままだった。同じ札を何度か見ていれば、最後に見たときの様子で考える */
  board_stale({ hour, me }) {
    const looks = new Map(hour.seen[me].map((s) => [`${s.spot}-${s.about}`, s]));
    const old = [...looks.values()].filter(
      (s) => hour.now.day - s.updatedAt.day >= RULES.staleDays,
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

/** 1人が出す意見。気になっていることと、入れたい場。今ある場のほかに思いつかなければ null */
interface Opinion {
  concern: ConcernId;
  about: MemberId | null;
  wish: Wish | null;
}

/**
 * その人が、いま話せること。入れたい場を思いつくものを先に話す。
 * どれも思いつかなければ、気になっていることだけを話す。困っているのに「何もない」とは言わない
 */
function opinionsOf(speaker: Speaker): Opinion[] {
  const all = ORDER.flatMap((concern): Opinion[] => {
    const found = CONCERNS[concern](speaker);
    if (!found) return [];
    const wish = found.wishes.find((w) => isMissing(speaker, w)) ?? null;
    return [{ concern, about: found.about ?? null, wish }];
  });
  const ready = all.filter((o) => o.wish);
  return ready.length ? ready : all;
}

/** いちばん多くの人が挙げたもの。同じ人数なら、先に並んでいるもの。場なら、MEMBERS の順で先の人が挙げたもの */
function mostCommon<T, K>(list: readonly T[], keyOf: (item: T) => K): K {
  const counts = new Map<K, number>();
  for (const item of list) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return [...counts].reduce((best, next) => (next[1] > best[1] ? next : best))[0];
}

/**
 * 集まった全員で、課題と、導入したい場を1つずつ考える。
 * 1人が1つずつ、いちばん気になっていることを出し、いちばん多くの人が挙げたものを選ぶ。
 * 言い出せるかは、会議室で開く会の正直さで決まる。1人ずつ順に聞くので、口に出しやすさは掛けない。
 * 前のふりかえりで出た課題より、まだ出ていないものを先にする。続けて遊んでいれば、前の期の最後の金曜も覚えている
 */
export function talkOver(hour: Hour, present: readonly MemberId[]): RetroNote {
  const { state, rng, now } = hour;
  const past = [...hour.history, { day: now.day, ticks: hour.ticks }].flatMap(({ day, ticks }) =>
    ticks.flatMap(({ events }, tick) => events.map((e) => ({ ...e, at: { day, tick } }))),
  );
  const known = new Set(
    [...state.earlier.flatMap((d) => d.ticks.flatMap((t) => t.events)), ...past].flatMap((e) =>
      e.type === 'retro_held' ? [e.note.concern] : [],
    ),
  );
  const isNew = (o: Opinion) => !known.has(o.concern);
  const opinions = present
    .filter((m) => chance(rng, honestyAt('meeting', state.members[m].trust)))
    .flatMap((me) => {
      const isTalkative = BALANCE.openness[me] >= RULES.talkative;
      const mine = opinionsOf({ hour, me, isTalkative, past });
      return mine.find(isNew) ?? mine[0] ?? [];
    })
    .sort((a, b) => ORDER.indexOf(a.concern) - ORDER.indexOf(b.concern));
  if (!opinions.length) return { concern: null, about: null, wish: null };

  const candidates = opinions.some(isNew) ? opinions.filter(isNew) : opinions;
  const concern = mostCommon(candidates, (o) => o.concern);
  const agreed = candidates.filter((o) => o.concern === concern);
  const about = mostCommon(agreed, (o) => o.about);
  const wishes = agreed.flatMap((o) => o.wish ?? []);
  if (!wishes.length) return { concern, about, wish: null };
  const keyOf = ({ tool, how }: Wish) => `${tool}-${how}`;
  const wanted = mostCommon(wishes, keyOf);
  return { concern, about, wish: wishes.find((w) => keyOf(w) === wanted)! };
}
