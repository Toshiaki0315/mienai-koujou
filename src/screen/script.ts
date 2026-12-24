// 昼の再生の台本。1日ぶんの動きと合図を先に決め、画面は時刻を渡して読むだけにする。
// 時刻の単位は時間。0 が9時台の始まり、8 が17時台の終わり（SPEC.md 7.4）。

import { BALANCE, MEMBERS, OWN_SPOT } from '../sim/balance';
import type { MemberId, SpotId } from '../sim/types';
import {
  besideSeatOf,
  frontOf,
  isSamePlace,
  lengthOf,
  pointAlong,
  route,
  SEAT,
  seatOf,
  standingPoint,
  standupPlace,
  strollPlace,
  type Place,
  type Point,
} from './layout';
import type { HelpPair, PublicBoard, PublicCard, PublicDay, PublicHour } from './public-day';
import { actionLabel, san, type Issue } from './words';

export interface Leg {
  from: number;
  to: number;
  points: readonly Point[];
}

interface Span {
  from: number;
  to: number;
}

/** 見た目の合図。from から to のあいだ出す */
export type Cue = Span &
  (
    | { type: 'speech'; member: MemberId; issue: Issue | null }
    | { type: 'ring'; member: MemberId }
    /** 助けに行く人の頭の上の「！」 */
    | { type: 'alert'; member: MemberId }
    /** 解けたしるし。2人に出す */
    | { type: 'solved'; members: readonly MemberId[] }
  );

export interface CardChange {
  at: number;
  member: MemberId;
  card: PublicCard;
}

export interface RecordLine {
  at: number;
  /** null は朝の操作 */
  tick: number | null;
  text: string;
  /** 操作していない日に、自分たちで動いた */
  selfRun: boolean;
}

export interface DayScript {
  day: number;
  legs: Record<MemberId, Leg[]>;
  start: Record<MemberId, Point>;
  cues: Cue[];
  cardChanges: CardChange[];
  records: RecordLine[];
  /** 助けに行くところ。ここだけゆっくり再生する */
  slow: Span[];
  /** 助け合い。「！」が出てから、解けたしるしが出るまで。日をまたぐときは、その日の端まで */
  helps: HelpScene[];
  /** 目を向けてほしいところ。助けに行くときと、解けたとき */
  highlights: Highlight[];
  /** 再生を終える時刻。1日の終わりぎわに見せ場があれば、見終わるまで少し延ばす */
  end: number;
}

export interface HelpScene extends Span, HelpPair {
  /** 席を立って歩き出す時刻。前の日から続いていれば null */
  leaveAt: number | null;
  /** 相手の席に着く時刻と、解ける時刻。日をまたぐときは、0より前や8よりあとになる */
  arriveAt: number;
  solvedAt: number;
}

export interface Highlight extends Span {
  pair: HelpPair;
  /** 寄り方の強さ。0 から 1 */
  strength: number;
}

/** 1時間の中での時刻。朝会のある時間、歩く時間、席にいる時間で分ける */
const STANDUP = { gathered: 0.14, speakTo: 0.66, back: 0.79, ring: 0.79, fidgetTo: 0.99 };
const WALK = { backFirst: 0.22, fidget: 0.18, done: 0.92, doneIfHelp: 0.7 };
const DESK = { back: 0.5, backToRing: 0.25, ring: 0.27 };
/** 相手の席に着く時刻 */
const HELP_ARRIVE = { standup: 0.98, walk: 0.98, desk: 0.62 };
/** 歩き出してから着くまで。ここをゆっくり再生する */
const HELP_TRAVEL = 0.18;
/** 「！」が出てから歩き出すまでの間。気づいたことが伝わるように、一拍おく */
const HELP_NOTICE = 0.1;
const SOLVED_AT = 0.72;
const SOLVED_HOURS = 0.4;
/** 寄り始めてから寄り切るまでと、もとに戻るまで */
const FOCUS_IN = 0.1;
const FOCUS_OUT = 0.28;
/** 解けたあと、まっすぐになった糸が消えるまで */
const KNOT_GONE = 0.12;
/** 助けに行く人が残す足あとの間隔（マス） */
const TRAIL_STEP = 0.45;
/** 場所の前で止まる長さ */
const PAUSE = 0.07;
/** 急がなくてよいときの速さ（マス毎時間） */
const EASY_PACE = 24;
const FIDGET_HOURS = 0.24;

const WALK_TICKS: ReadonlySet<number> = new Set(BALANCE.walkTicks);

const find = <T extends PublicHour['events'][number]['type']>(hour: PublicHour, type: T) =>
  hour.events.filter((e): e is Extract<typeof e, { type: T }> => e.type === type);

/** 席のまわりを少し歩いて戻る道順。床の内側へ出る */
function fidgetPath(member: MemberId): Point[] {
  const { x, y } = SEAT[member];
  const inward = y > 5 ? -1 : 1;
  return [
    { x, y },
    { x: x + 0.7, y },
    { x: x + 0.7, y: y + inward * 0.7 },
    { x: x - 0.6, y: y + inward * 0.7 },
    { x: x - 0.6, y },
    { x, y },
  ];
}

/** checkedAt は、近くで確かめた時刻。記録を起きた順に並べるために使う */
export function writeScript(view: PublicDay, checkedAt?: number): DayScript {
  const { kanban, andon } = view.tools;
  const legs: DayScript['legs'] = { sato: [], tanaka: [], suzuki: [] };
  const cues: Cue[] = [];
  const cardChanges: CardChange[] = [];
  const records: RecordLine[] = [];
  const slow: Span[] = [];
  const highlights: Highlight[] = [];
  const helps: HelpScene[] = [];
  if (view.helpAtStart) {
    const solvedTick = view.hours.findIndex((h) => find(h, 'solved_together').length > 0);
    helps.push({
      ...view.helpAtStart,
      from: 0,
      to: Infinity,
      leaveAt: null,
      arriveAt: solvedTick - (BALANCE.helpHours - 1) + HELP_ARRIVE.walk,
      solvedAt: solvedTick + SOLVED_AT,
    });
  }

  const board: PublicBoard = view.boardAtStart
    ? { ...view.boardAtStart }
    : { sato: null, tanaka: null, suzuki: null };
  let help: HelpPair | null = view.helpAtStart;
  /** 用事がないときにいる場所。助け合いの最中は相手の席の横 */
  const baseOf = (m: MemberId): Place =>
    help?.helper === m ? besideSeatOf(help.owner, m) : seatOf(m);
  const isHelping = (m: MemberId) => help?.helper === m || help?.owner === m;

  const at: Record<MemberId, Place> = {
    sato: baseOf('sato'),
    tanaka: baseOf('tanaka'),
    suzuki: baseOf('suzuki'),
  };
  const start: DayScript['start'] = {
    sato: standingPoint(at.sato),
    tanaka: standingPoint(at.tanaka),
    suzuki: standingPoint(at.suzuki),
  };

  function go(member: MemberId, to: Place, from: number, until: number): void {
    if (isSamePlace(at[member], to)) return;
    legs[member].push({ from, to: until, points: route(at[member], to) });
    at[member] = to;
  }

  function fidget(member: MemberId, from: number, until = from + FIDGET_HOURS): void {
    legs[member].push({ from, to: until, points: fidgetPath(member) });
  }

  function record(tick: number | null, time: number, text: string, selfRun = false): void {
    records.push({ at: time, tick, text, selfRun });
  }

  /** passed の場所を回る。ボードがあれば最後に寄り、書いた札をそのまま見られるようにする */
  function walk(member: MemberId, passed: readonly SpotId[], from: number, until: number) {
    const arrivals = new Map<SpotId, number>();
    if (passed.length === 0) {
      const turn = strollPlace(member);
      const points = [...route(at[member], turn), ...route(turn, seatOf(member)).slice(1)];
      legs[member].push({ from, to: until, points });
      at[member] = seatOf(member);
      return arrivals;
    }

    const others = passed.filter((s) => s !== kanban);
    const laneX = (s: SpotId) => frontOf(s, member)[0]!.x;
    const toRight = [...others].sort((a, b) => laneX(a) - laneX(b));
    const last: { spot: SpotId | null; place: Place }[] =
      kanban && passed.includes(kanban)
        ? [{ spot: kanban, place: frontOf(kanban, member) }]
        : kanban === OWN_SPOT[member]
          ? [{ spot: null, place: seatOf(member) }]
          : [];
    const [shortest] = [toRight, [...toRight].reverse()]
      .map((order) => [...order.map((spot) => ({ spot, place: frontOf(spot, member) })), ...last])
      .map((candidate) => {
        const places = [at[member], ...candidate.map((s) => s.place)];
        const lengths = places.slice(1).map((p, i) => lengthOf(route(places[i]!, p)));
        return { candidate, lengths, total: lengths.reduce((a, b) => a + b, 0) };
      })
      .sort((a, b) => a.total - b.total);

    const { candidate, lengths, total } = shortest!;
    const moving = until - from - PAUSE * candidate.length;
    const pace = Math.max(EASY_PACE, total / moving);
    let time = from;
    candidate.forEach(({ spot, place }, i) => {
      const arrive = time + lengths[i]! / pace;
      go(member, place, time, arrive);
      if (spot) arrivals.set(spot, arrive);
      time = arrive + PAUSE;
    });
    return arrivals;
  }

  const morning = actionLabel(view.action);
  if (morning) record(null, 0, morning);
  if (view.check) {
    const { member, tick } = view.check;
    record(tick, checkedAt ?? tick, `${san(member)}を、近くで確かめた`);
  }

  view.hours.forEach((hour, tick) => {
    const { people } = hour;
    const [departure] = find(hour, 'went_to_help');
    const rings = find(hour, 'rang');
    const hasStandup = view.tools.standup && tick === 0;
    const isWalk = !hasStandup && WALK_TICKS.has(tick);
    const leaves = (m: MemberId) => departure?.helper === m || departure?.owner === m;
    const ringAt = new Map<MemberId, number>();

    if (hasStandup) {
      for (const m of MEMBERS) go(m, standupPlace(kanban, m), tick, tick + STANDUP.gathered);
      const spoke = find(hour, 'spoke');
      for (const { member, issue } of spoke) {
        const span = { from: tick + STANDUP.gathered, to: tick + STANDUP.speakTo };
        cues.push({ type: 'speech', ...span, member, issue });
        if (issue) record(tick, span.from, `朝会で、${san(member)}「${issue.text}」`);
      }
      if (spoke.every((e) => !e.issue))
        record(tick, tick + STANDUP.gathered, '朝会は、3人とも「順調です」');
      for (const m of MEMBERS) {
        const rang = rings.some((r) => r.member === m);
        if (leaves(m) && !rang) continue;
        go(m, baseOf(m), tick + STANDUP.speakTo, tick + STANDUP.back);
        if (people[m].stoodUp && !isHelping(m) && !leaves(m))
          fidget(m, tick + STANDUP.back, tick + STANDUP.fidgetTo);
      }
    } else if (isWalk) {
      const done = tick + (departure ? WALK.doneIfHelp : WALK.done);
      for (const m of MEMBERS) {
        if (isHelping(m)) continue;
        let from = tick;
        if (people[m].stoodUp) {
          // 前の時間まで人を助けていたら、まず自分の席へ戻る
          if (!isSamePlace(at[m], seatOf(m))) {
            go(m, seatOf(m), from, from + WALK.backFirst);
            from += WALK.backFirst;
          }
          fidget(m, from, from + WALK.fidget);
          from += WALK.fidget;
        }
        const arrivals = walk(m, people[m].passed, from, done);
        ringAt.set(m, (andon && arrivals.get(andon)) ?? tick);
      }
    } else {
      for (const m of MEMBERS) {
        const rang = rings.some((r) => r.member === m);
        if (leaves(m) && !rang) continue;
        go(m, baseOf(m), tick, tick + (rang ? DESK.backToRing : DESK.back));
        // 3人が同時に立つと、そろって見えて不自然なので少しずらす
        const wait = 0.02 + MEMBERS.indexOf(m) * 0.1;
        if (people[m].stoodUp && !isHelping(m) && !leaves(m)) fidget(m, tick + DESK.back + wait);
      }
    }

    for (const { during, member, card } of find(hour, 'wrote')) {
      const time = {
        standup: STANDUP.gathered,
        walk: departure ? WALK.doneIfHelp : WALK.done,
        hourEnd: SOLVED_AT,
      }[during];
      cardChanges.push({ at: tick + time, member, card });
      // 朝会で話した分と、赤い札の書き直しは、記録に重ねて残さない
      if (during === 'walk' && card.status === 'stuck' && board[member]?.status !== 'stuck')
        record(tick, tick + time, `${san(member)}が、札に「${card.issue!.text}」と書いた`);
      board[member] = card;
    }

    for (const { member, issue } of rings) {
      const time = ringAt.get(member) ?? tick + (hasStandup ? STANDUP.ring : DESK.ring);
      cues.push({ type: 'ring', from: time, to: time + 0.35, member });
      record(tick, time, `${san(member)}が、あんどんを鳴らした「${issue.text}」`);
    }

    if (departure) {
      const { helper, owner } = departure;
      const until = tick + HELP_ARRIVE[hasStandup ? 'standup' : isWalk ? 'walk' : 'desk'];
      // あんどんが鳴ったなら、気づくのはそのあと
      const heard = Math.max(0, ...cues.filter((c) => c.type === 'ring').map((c) => c.from + 0.02));
      const from = Math.max(until - HELP_TRAVEL - HELP_NOTICE, heard);
      const leaveAt = Math.max(until - HELP_TRAVEL, from + HELP_NOTICE / 2);
      help = { helper, owner };
      go(helper, besideSeatOf(owner, helper), leaveAt, until);
      go(owner, seatOf(owner), from, until - 0.04);
      cues.push({ type: 'alert', from, to: until, member: helper });
      slow.push({ from: leaveAt, to: until });
      highlights.push({ from, to: until, pair: help, strength: 1 });
      const solvedAt = tick + BALANCE.helpHours - 1 + SOLVED_AT;
      helps.push({ helper, owner, from, to: Infinity, leaveAt, arriveAt: until, solvedAt });
      record(tick, from, `${san(helper)}が、${san(owner)}のところへ行った`, !view.operated);
    }

    for (const { helper, owner } of find(hour, 'solved_together')) {
      const from = tick + SOLVED_AT;
      cues.push({ type: 'solved', from, to: from + SOLVED_HOURS, members: [helper, owner] });
      highlights.push({
        from: from - FOCUS_IN,
        to: from + SOLVED_HOURS / 2,
        pair: { helper, owner },
        strength: 0.6,
      });
      record(tick, from, `${san(owner)}の困りごとが、${san(helper)}と一緒に解けた`);
      help = null;
      helps.at(-1)!.to = from;
    }
  });

  records.sort((a, b) => a.at - b.at);
  const end = Math.max(BALANCE.ticksPerDay, ...highlights.map((h) => h.to + FOCUS_OUT));
  return { day: view.day, legs, start, cues, cardChanges, records, slow, helps, highlights, end };
}

export interface Pose {
  point: Point;
  moving: boolean;
  /** 顔の向き。-1 は左、1 は右、0 は正面 */
  facing: -1 | 0 | 1;
}

const easeInOut = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

const otherOf = ({ helper, owner }: HelpPair, member: MemberId) =>
  member === helper ? owner : helper;

/** 助け合いのあいだ、立ち止まっている人は相手のほうを向く */
function facingPartner(
  script: DayScript,
  member: MemberId,
  { x }: Point,
  time: number,
): Pose['facing'] {
  const help = script.helps.find(
    (h) =>
      (h.helper === member || h.owner === member) &&
      h.from <= time &&
      time < Math.min(h.to, h.solvedAt) + SOLVED_HOURS,
  );
  if (!help) return 0;
  const partner = otherOf(help, member);
  const leg = script.legs[partner].findLast((l) => l.from <= time);
  const partnerX = (leg?.points.at(-1) ?? script.start[partner]).x;
  return partnerX > x ? 1 : partnerX < x ? -1 : 0;
}

export function poseAt(script: DayScript, member: MemberId, time: number): Pose {
  const leg = script.legs[member].findLast((l) => l.from <= time);
  if (!leg || time >= leg.to) {
    const point = leg?.points.at(-1) ?? script.start[member];
    return { point, moving: false, facing: facingPartner(script, member, point, time) };
  }

  const total = lengthOf(leg.points);
  const along = (t: number) => pointAlong(leg.points, easeInOut(t) * total);
  const progress = (time - leg.from) / (leg.to - leg.from);
  const point = along(progress);
  const dx = along(Math.min(1, progress + 0.02)).x - point.x;
  return { point, moving: true, facing: Math.abs(dx) < 0.01 ? 0 : dx > 0 ? 1 : -1 };
}

/** その時刻のボード。書かれたままの内容 */
export function boardAt(view: PublicDay, script: DayScript, time: number): PublicBoard | null {
  if (!view.boardAtStart) return null;
  const board = { ...view.boardAtStart };
  for (const change of script.cardChanges)
    if (change.at <= time) board[change.member] = change.card;
  return board;
}

/** 目を向けてほしい2人と、その強さ（0 から 1）。なければ null */
export interface Focus extends HelpPair {
  amount: number;
}

export function focusAt(script: DayScript, time: number): Focus | null {
  for (const { from, to, pair, strength } of script.highlights) {
    const rise = easeInOut(clamp01((time - from) / FOCUS_IN));
    const fall = easeInOut(clamp01((to + FOCUS_OUT - time) / FOCUS_OUT));
    const amount = strength * Math.min(rise, fall);
    if (amount > 0) return { ...pair, amount };
  }
  return null;
}

/** 助けに行く人が、ここまでに残した足あと。点は歩いた順 */
export function trailAt(script: DayScript, time: number): { member: MemberId; points: Point[] } | null {
  const focus = focusAt(script, time);
  const help = focus && script.helps.findLast((h) => h.leaveAt !== null && h.leaveAt <= time);
  if (!help || time > help.arriveAt + FOCUS_OUT) return null;
  const leg = script.legs[help.helper].find((l) => l.from === help.leaveAt);
  if (!leg) return null;
  const progress = easeInOut(clamp01((time - leg.from) / (leg.to - leg.from)));
  const walked = lengthOf(leg.points) * progress;
  const points = Array.from({ length: Math.floor(walked / TRAIL_STEP) }, (_, i) =>
    pointAlong(leg.points, (i + 0.5) * TRAIL_STEP),
  );
  return { member: help.helper, points };
}

/** 2人のあいだの、もつれた糸。progress が 1 になると、ほどけてまっすぐになる */
export function knotAt(script: DayScript, time: number): { point: Point; progress: number } | null {
  const help = script.helps.find((h) => h.arriveAt <= time && time < h.solvedAt + KNOT_GONE);
  if (!help) return null;
  const [a, b] = [besideSeatOf(help.owner, help.helper), seatOf(help.owner)].map(standingPoint);
  return {
    point: { x: (a!.x + b!.x) / 2, y: a!.y },
    progress: clamp01((time - help.arriveAt) / (help.solvedAt - help.arriveAt)),
  };
}

export const cuesAt = (script: DayScript, time: number) =>
  script.cues.filter((c) => c.from <= time && time < c.to);

/** その時刻に、member が関わっている助け合い。同じ時間のうちなら、始まる前と解けたあとも返す */
export function helpAround(script: DayScript, member: MemberId, time: number) {
  const tick = Math.floor(time);
  const help = script.helps.find(
    (h) =>
      (h.helper === member || h.owner === member) &&
      Math.floor(h.from) <= tick &&
      tick <= Math.floor(h.to),
  );
  if (!help) return null;
  return {
    role: help.helper === member ? ('helper' as const) : ('owner' as const),
    partner: help.helper === member ? help.owner : help.helper,
    phase:
      time < help.from ? ('before' as const) : time < help.to ? ('during' as const) : ('after' as const),
  };
}
