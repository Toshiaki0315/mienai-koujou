// 昼の再生の台本。1日ぶんの動きと合図を先に決め、画面は時刻を渡して読むだけにする。
// 時刻の単位は時間。0 が9時台の始まり、8 が17時台の終わり（SPEC.md 7.4）。

import { BALANCE, forEachMember, MEMBERS, OWN_SPOT } from '../sim/balance';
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
  meetingPlace,
  strollPlace,
  type Place,
  type Point,
} from './layout';
import {
  boardsWith,
  isSamePair,
  type HelpPair,
  type PlacedBoard,
  type PublicCard,
  type PublicDay,
  type PublicHour,
} from './public-day';
import { actionLabel, san, TOOL_NAME, type Issue } from './words';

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
    | { type: 'ring'; member: MemberId; spot: SpotId }
    /** チャットに書き込んだ */
    | { type: 'post'; member: MemberId; issue: Issue }
    /** ボードごとに札が違うのを見て、首をかしげた */
    | { type: 'puzzled'; member: MemberId }
    /** 助けに行く人の頭の上の「！」 */
    | { type: 'alert'; member: MemberId }
    /** 解けたしるし。2人に出す */
    | { type: 'solved'; members: readonly MemberId[] }
  );

export interface CardChange {
  at: number;
  member: MemberId;
  spot: SpotId;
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
  /** 助けに行くところ。ここだけゆっくり再生する。重なりはなく、早い順 */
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

/** 1時間の中での時刻。会のある時間、歩く時間、席にいる時間で分ける */
/** ふりかえりは、会議室から戻る時間をとって、少し早めに終える */
const RETRO = { gathered: 0.14, talkTo: 0.74, back: 0.9 };
const MEETING = { gathered: 0.14, speakTo: 0.66, back: 0.79, ring: 0.79, fidgetTo: 0.99 };
const WALK = { backFirst: 0.22, fidget: 0.18, done: 0.92, doneIfHelp: 0.7 };
const DESK = { back: 0.5, backToRing: 0.25, ring: 0.27 };
/** 相手の席に着く時刻 */
const HELP_ARRIVE = { meeting: 0.98, walk: 0.98, desk: 0.62 };
/** 歩き出してから着くまで。ここをゆっくり再生する */
const HELP_TRAVEL = 0.18;
/** 「！」が出てから歩き出すまでの間。気づいたことが伝わるように、一拍おく */
const HELP_NOTICE = 0.1;
/** 解けた合図が出る時刻。会のある時間は、2人が席に戻ってからにする */
const SOLVED_AT = { usual: 0.72, meeting: 0.82, retro: 0.93 };
const SOLVED_HOURS = 0.4;
/** 寄り始めてから寄り切るまでと、もとに戻るまで */
export const FOCUS_IN = 0.1;
export const FOCUS_OUT = 0.28;
/** 解けたあと、まっすぐになった糸が消えるまで */
const KNOT_GONE = 0.12;
/** 助けに行く人が残す足あとの間隔（マス） */
const TRAIL_STEP = 0.45;
/** 場所の前で止まる長さ */
const PAUSE = 0.07;
/** 急がなくてよいときの速さ（マス毎時間） */
const EASY_PACE = 24;
const FIDGET_HOURS = 0.24;
/** 会のない時間に、チャットへ書き込む時刻と、書き込みを見せる長さ */
const POST = { at: 0.06, hours: 0.42 };
/** 首をかしげている長さ */
const PUZZLED_HOURS = 0.3;

const WALK_TICKS: ReadonlySet<number> = new Set(BALANCE.walkTicks);

const find = <T extends PublicHour['events'][number]['type']>(hour: PublicHour, type: T) =>
  hour.events.filter((e): e is Extract<typeof e, { type: T }> => e.type === type);

/** 重なっているところを、ひとつにまとめる */
function mergeSpans(spans: readonly Span[]): Span[] {
  const merged: Span[] = [];
  for (const span of spans.toSorted((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && span.from < last.to) last.to = Math.max(last.to, span.to);
    else merged.push({ ...span });
  }
  return merged;
}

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
  const { kanban } = view.tools;
  const legs: DayScript['legs'] = forEachMember(() => []);
  const cues: Cue[] = [];
  const cardChanges: CardChange[] = [];
  const records: RecordLine[] = [];
  const slow: Span[] = [];
  const highlights: Highlight[] = [];
  const helps: HelpScene[] = [];
  /** その時間に解けるときの時刻。翌日の9時台なら、朝会があるかどうかで決める */
  const solvedTime = (tick: number) => {
    const hour = view.hours[tick];
    if (hour?.retro) return tick + SOLVED_AT.retro;
    const hasMeeting = hour ? hour.meeting : view.tools.standup;
    return tick + SOLVED_AT[hasMeeting ? 'meeting' : 'usual'];
  };
  for (const pair of view.helpsAtStart) {
    const solvedTick = view.hours.findIndex((h) =>
      find(h, 'solved_together').some((e) => isSamePair(e, pair)),
    );
    helps.push({
      ...pair,
      from: 0,
      to: Infinity,
      leaveAt: null,
      arriveAt: solvedTick - (BALANCE.helpHours - 1) + HELP_ARRIVE.walk,
      solvedAt: solvedTime(solvedTick),
    });
  }

  let boards = view.boardsAtStart;
  let ongoing = view.helpsAtStart;
  /** 用事がないときにいる場所。助け合いの最中は相手の席の横 */
  const baseOf = (m: MemberId): Place => {
    const helping = ongoing.find((h) => h.helper === m);
    return helping ? besideSeatOf(helping.owner, m) : seatOf(m);
  };
  const isHelping = (m: MemberId) => ongoing.some((h) => h.helper === m || h.owner === m);

  const at = forEachMember(baseOf);
  const start = forEachMember((m) => standingPoint(at[m]));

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

  /** passed の場所を回る。ボードには最後に寄り、書いた札をそのまま見られるようにする */
  function walk(member: MemberId, passed: readonly SpotId[], from: number, until: number) {
    const arrivals = new Map<SpotId, number>();
    if (passed.length === 0) {
      const turn = strollPlace(member);
      const points = [...route(at[member], turn), ...route(turn, seatOf(member)).slice(1)];
      legs[member].push({ from, to: until, points });
      at[member] = seatOf(member);
      return arrivals;
    }

    const laneX = (s: SpotId) => frontOf(s, member)[0]!.x;
    /** 左から順と、右から順 */
    const bothWays = (spots: readonly SpotId[]) => {
      const toRight = [...spots].sort((a, b) => laneX(a) - laneX(b));
      return [toRight, toRight.toReversed()];
    };
    const boardStops = bothWays(passed.filter((s) => kanban.includes(s)));
    const ownBoard = kanban.includes(OWN_SPOT[member])
      ? [{ spot: null, place: seatOf(member) }]
      : [];
    const [shortest] = bothWays(passed.filter((s) => !kanban.includes(s)))
      .flatMap((others) => boardStops.map((stops) => [...others, ...stops]))
      .map((order) => {
        const candidate: { spot: SpotId | null; place: Place }[] = [
          ...order.map((spot) => ({ spot, place: frontOf(spot, member) })),
          ...ownBoard,
        ];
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

  for (const action of view.actions) record(null, 0, actionLabel(action)!);
  if (view.check) {
    const { member, tick } = view.check;
    record(tick, checkedAt ?? tick, `${san(member)}を、近くで確かめた`);
  }

  view.hours.forEach((hour, tick) => {
    const { people } = hour;
    const departures = find(hour, 'went_to_help');
    const hasDeparture = departures.length > 0;
    const rings = find(hour, 'rang');
    const { meeting, retro } = hour;
    const isWalk = !meeting && !retro && WALK_TICKS.has(tick);
    const leaves = (m: MemberId) => departures.some((d) => d.helper === m || d.owner === m);
    const arrivalsOf = new Map<MemberId, ReadonlyMap<SpotId, number>>();

    if (meeting) {
      const name = TOOL_NAME[meeting];
      for (const m of MEMBERS)
        go(m, meetingPlace(kanban[0] ?? 'meeting', m), tick, tick + MEETING.gathered);
      const spoke = find(hour, 'spoke');
      for (const { member, issue } of spoke) {
        const span = { from: tick + MEETING.gathered, to: tick + MEETING.speakTo };
        cues.push({ type: 'speech', ...span, member, issue });
        if (issue) record(tick, span.from, `${name}で、${san(member)}「${issue.text}」`);
      }
      if (spoke.every((e) => !e.issue))
        record(tick, tick + MEETING.gathered, `${name}は、全員が「順調です」`);
      for (const m of MEMBERS) {
        const rang = rings.some((r) => r.member === m);
        if (leaves(m) && !rang) continue;
        go(m, baseOf(m), tick + MEETING.speakTo, tick + MEETING.back);
        if (people[m].stoodUp && !isHelping(m) && !leaves(m))
          fidget(m, tick + MEETING.back, tick + MEETING.fidgetTo);
      }
    } else if (retro) {
      for (const m of MEMBERS) {
        go(m, meetingPlace('meeting', m), tick, tick + RETRO.gathered);
        go(m, baseOf(m), tick + RETRO.talkTo, tick + RETRO.back);
      }
      record(tick, tick + RETRO.gathered, '会議室で、ふりかえりを開いた');
    } else if (isWalk) {
      const done = tick + (hasDeparture ? WALK.doneIfHelp : WALK.done);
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
        arrivalsOf.set(m, walk(m, people[m].passed, from, done));
      }
    } else {
      for (const m of MEMBERS) {
        const rang = rings.some((r) => r.member === m);
        if (leaves(m) && !rang) continue;
        go(m, baseOf(m), tick, tick + (rang ? DESK.backToRing : DESK.back));
        // 何人かが同時に立つと、そろって見えて不自然なので少しずらす
        const wait = 0.02 + MEMBERS.indexOf(m) * 0.045;
        if (people[m].stoodUp && !isHelping(m) && !leaves(m)) fidget(m, tick + DESK.back + wait);
      }
    }

    for (const { during, member, spot, card } of find(hour, 'wrote')) {
      const time = {
        meeting: MEETING.gathered,
        walk: hasDeparture ? WALK.doneIfHelp : WALK.done,
        hourEnd: solvedTime(tick) - tick,
      }[during];
      cardChanges.push({ at: tick + time, member, spot, card });
      const wasStuck = boards.some((b) => b.cards[member]?.status === 'stuck');
      // 会で話した分と、赤い札の書き直しは、記録に重ねて残さない
      if (during === 'walk' && card.status === 'stuck' && !wasStuck)
        record(tick, tick + time, `${san(member)}が、札に「${card.issue!.text}」と書いた`);
      boards = boardsWith(boards, { spot, member, card });
    }

    for (const { member, about, spot } of find(hour, 'puzzled')) {
      // 自分の席の横のボードなら、席に戻ってから見比べる
      const time = arrivalsOf.get(member)?.get(spot) ?? tick + WALK.doneIfHelp;
      const to = Math.min(time + PUZZLED_HOURS, BALANCE.ticksPerDay);
      cues.push({ type: 'puzzled', from: time, to, member });
      record(tick, time, `${san(member)}が、${san(about)}の札の食い違いに首をかしげた`);
    }

    for (const { member, spot, issue } of rings) {
      // 通りがかりに鳴らすか、席の横で鳴らす
      const time = isWalk
        ? (arrivalsOf.get(member)?.get(spot) ?? tick)
        : tick + (meeting ? MEETING.ring : DESK.ring);
      cues.push({ type: 'ring', from: time, to: time + 0.35, member, spot });
      record(tick, time, `${san(member)}が、あんどんを鳴らした「${issue.text}」`);
    }

    for (const { member, issue } of find(hour, 'posted')) {
      const time = tick + (meeting ? MEETING.back : POST.at);
      cues.push({ type: 'post', from: time, to: time + POST.hours, member, issue });
      record(tick, time, `${san(member)}が、チャットに「${issue.text}」と書いた`);
    }

    for (const { helper, owner } of departures) {
      const until = tick + HELP_ARRIVE[meeting || retro ? 'meeting' : isWalk ? 'walk' : 'desk'];
      // あんどんが鳴ったか、チャットに書かれたなら、気づくのはそのあと
      const heard = Math.max(
        0,
        ...cues.filter((c) => c.type === 'ring' || c.type === 'post').map((c) => c.from + 0.02),
      );
      const from = Math.max(until - HELP_TRAVEL - HELP_NOTICE, heard);
      const leaveAt = Math.max(until - HELP_TRAVEL, from + HELP_NOTICE / 2);
      const pair = { helper, owner };
      ongoing = [...ongoing, pair];
      go(helper, besideSeatOf(owner, helper), leaveAt, until);
      go(owner, seatOf(owner), from, until - 0.04);
      cues.push({ type: 'alert', from, to: until, member: helper });
      slow.push({ from: leaveAt, to: until });
      highlights.push({ from, to: until, pair, strength: 1 });
      const solvedAt = solvedTime(tick + BALANCE.helpHours - 1);
      helps.push({ helper, owner, from, to: Infinity, leaveAt, arriveAt: until, solvedAt });
      record(tick, from, `${san(helper)}が、${san(owner)}のところへ行った`, !view.operated);
    }

    for (const { helper, owner } of find(hour, 'solved_together')) {
      const from = solvedTime(tick);
      cues.push({ type: 'solved', from, to: from + SOLVED_HOURS, members: [helper, owner] });
      highlights.push({
        from: from - FOCUS_IN,
        to: from + SOLVED_HOURS / 2,
        pair: { helper, owner },
        strength: 0.6,
      });
      record(tick, from, `${san(owner)}の困りごとが、${san(helper)}と一緒に解けた`);
      ongoing = ongoing.filter((h) => !isSamePair(h, { helper, owner }));
      helps.findLast((h) => isSamePair(h, { helper, owner }))!.to = from;
    }
  });

  records.sort((a, b) => a.at - b.at);
  const end = Math.max(BALANCE.ticksPerDay, ...highlights.map((h) => h.to + FOCUS_OUT));
  return {
    day: view.day,
    legs,
    start,
    cues,
    cardChanges,
    records,
    slow: mergeSpans(slow),
    helps,
    highlights,
    end,
  };
}

export interface Pose {
  point: Point;
  moving: boolean;
  /** 顔の向き。-1 は左、1 は右、0 は正面 */
  facing: -1 | 0 | 1;
}

export const easeInOut = (t: number) => t * t * (3 - 2 * t);
export const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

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
export function boardsAt(
  view: PublicDay,
  script: DayScript,
  time: number,
): readonly PlacedBoard[] {
  return script.cardChanges
    .filter((change) => change.at <= time)
    .reduce(boardsWith, view.boardsAtStart);
}

/** 目を向けてほしい人と、その強さ（0 から 1）。何組かが同時に動くこともある。なければ null */
export interface Focus {
  members: ReadonlySet<MemberId>;
  amount: number;
}

export function focusAt(script: DayScript, time: number): Focus | null {
  const shown = script.highlights
    .map(({ from, to, pair, strength }) => {
      const rise = easeInOut(clamp01((time - from) / FOCUS_IN));
      const fall = easeInOut(clamp01((to + FOCUS_OUT - time) / FOCUS_OUT));
      return { pair, amount: strength * Math.min(rise, fall) };
    })
    .filter((h) => h.amount > 0);
  if (!shown.length) return null;
  return {
    members: new Set(shown.flatMap(({ pair }) => [pair.helper, pair.owner])),
    amount: Math.max(...shown.map((h) => h.amount)),
  };
}

export interface Trail {
  member: MemberId;
  points: Point[];
}

/** 助けに行く人が、ここまでに残した足あと。点は歩いた順 */
export function trailsAt(script: DayScript, time: number): Trail[] {
  if (!focusAt(script, time)) return [];
  return script.helps
    .filter((h) => h.leaveAt !== null && h.leaveAt <= time && time <= h.arriveAt + FOCUS_OUT)
    .flatMap(({ helper, leaveAt }) => {
      const leg = script.legs[helper].find((l) => l.from === leaveAt);
      if (!leg) return [];
      const progress = easeInOut(clamp01((time - leg.from) / (leg.to - leg.from)));
      const walked = lengthOf(leg.points) * progress;
      const points = Array.from({ length: Math.floor(walked / TRAIL_STEP) }, (_, i) =>
        pointAlong(leg.points, (i + 0.5) * TRAIL_STEP),
      );
      return [{ member: helper, points }];
    });
}

export interface Knot {
  point: Point;
  progress: number;
}

/** 助け合っている2人のあいだの、もつれた糸。progress が 1 になると、ほどけてまっすぐになる */
export const knotsAt = (script: DayScript, time: number): Knot[] =>
  script.helps
    .filter((h) => h.arriveAt <= time && time < h.solvedAt + KNOT_GONE)
    .flatMap((h) => knotOf(script, h, time) ?? []);

function knotOf(script: DayScript, help: HelpScene, time: number): Knot | null {
  const [a, b] = [besideSeatOf(help.owner, help.helper), seatOf(help.owner)].map(standingPoint);
  // 会に出ているあいだは、2人とも席にいないので出さない
  const isAt = (member: MemberId, { x, y }: Point) => {
    const { point } = poseAt(script, member, time);
    return Math.hypot(point.x - x, point.y - y) < 0.05;
  };
  if (!isAt(help.helper, a!) || !isAt(help.owner, b!)) return null;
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
