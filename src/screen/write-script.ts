// 昼の再生の台本を書く。1日ぶんの動きと合図を、時刻を付けて並べる（SPEC.md 7.4）。
// 読む側は script.ts。

import { BALANCE, forEachMember, isHeardByAll, MEMBERS, OWN_SPOT } from '../sim/balance';
import type { MemberId, RetroNote, SpotId } from '../sim/types';
import {
  besideSeatOf,
  frontOf,
  isSamePlace,
  lengthOf,
  meetingPlace,
  outsidePlace,
  route,
  SEAT,
  seatOf,
  standingPoint,
  strollPlace,
  type Place,
  type Point,
} from './layout';
import {
  boardsWith,
  isInPair,
  isSamePair,
  type HelpPair,
  type PublicDay,
  type PublicEvent,
  type PublicHour,
} from './public-day';
import {
  FOCUS_IN,
  FOCUS_OUT,
  SOLVED_HOURS,
  type CardChange,
  type Cue,
  type DayScript,
  type HelpScene,
  type Highlight,
  type LampChange,
  type RecordLine,
  type SlowSpan,
} from './script';
import { HELP_SECONDS, RETRO_SECONDS } from './playback';
import { actionLabel, ELSEWHERE, rangeWords, retroWords, san, SPOT_NAME, TOOL_NAME } from './words';

// 1時間の中での時刻。会のある時間、ふりかえりの時間、歩く時間、席にいる時間で分ける
const MEETING = { gathered: 0.14, speakTo: 0.66, back: 0.79, ring: 0.79, fidgetTo: 0.99 };
/** ふりかえりは、会議室から戻る時間をとって、少し早めに終える。この時間には、ほかのことが起きない */
const RETRO = { gathered: 0.14, noteTo: 0.58, talkTo: 0.74, back: 0.9 };
const WALK = { backFirst: 0.22, fidget: 0.18, done: 0.92, doneIfHelp: 0.7 };
const DESK = { back: 0.5, backToRing: 0.25, ring: 0.27 };
/** 相手の席に着く時刻 */
const HELP_ARRIVE = { meeting: 0.98, walk: 0.98, desk: 0.62 };
/** 歩き出してから着くまで。ここをゆっくり再生する */
const HELP_TRAVEL = 0.18;
/** 「！」が出てから歩き出すまでの間。気づいたことが伝わるように、一拍おく */
const HELP_NOTICE = 0.1;
/** 解けた合図が出る時刻。会のある時間は、2人が席に戻ってからにする */
const SOLVED_AT = { usual: 0.72, meeting: 0.82 };
/** 場所の前で止まる長さ */
const PAUSE = 0.07;
/** 急がなくてよいときの速さ（マス毎時間） */
const EASY_PACE = 24;
const FIDGET_HOURS = 0.24;
const RING_HOURS = 0.35;
/** 会のない時間に、チャットへ書き込む時刻と、書き込みを見せる長さ */
const POST = { at: 0.06, hours: 0.42 };
/** 首をかしげている長さ */
const PUZZLED_HOURS = 0.3;

const WALK_TICKS: ReadonlySet<number> = new Set(BALANCE.walkTicks);

type EventOf<T extends PublicEvent['type']> = Extract<PublicEvent, { type: T }>;

const find = <T extends PublicEvent['type']>(hour: PublicHour, type: T) =>
  hour.events.filter((e): e is EventOf<T> => e.type === type);

/** 重なっているところを、ひとつにまとめる */
function mergeSpans(spans: readonly SlowSpan[]): SlowSpan[] {
  const merged: SlowSpan[] = [];
  for (const span of spans.toSorted((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && span.from < last.to) {
      last.to = Math.max(last.to, span.to);
      last.seconds = Math.max(last.seconds, span.seconds);
    }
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

/** その時間を、全員がどこで過ごすか */
type HourKind = 'meeting' | 'walk' | 'desk';

function kindOf(hour: PublicHour, tick: number): HourKind {
  if (hour.meeting) return 'meeting';
  return WALK_TICKS.has(tick) ? 'walk' : 'desk';
}

/** 場所ごとの、前に着いた時刻 */
type Arrivals = ReadonlyMap<SpotId, number>;

/** いま書いている1時間 */
interface Now {
  tick: number;
  hour: PublicHour;
  kind: HourKind;
  departures: readonly EventOf<'went_to_help'>[];
  rings: readonly EventOf<'rang'>[];
  /** 歩き終える時刻。助けに行く人がいれば、早めに終える */
  walkDone: number;
  arrivals: Map<MemberId, Arrivals>;
}

const leaves = ({ departures }: Now, member: MemberId) =>
  departures.some((d) => isInPair(d, member));
const rings = (now: Now, member: MemberId) => now.rings.some((r) => r.member === member);

/** checkedAt は、近くで確かめた時刻。記録を起きた順に並べるために使う */
export const writeScript = (view: PublicDay, checkedAt?: number): DayScript =>
  new ScriptWriter(view).write(checkedAt);

class ScriptWriter {
  private readonly legs: DayScript['legs'] = forEachMember(() => []);
  private readonly cues: Cue[] = [];
  private readonly cardChanges: CardChange[] = [];
  private readonly lampChanges: LampChange[] = [];
  private readonly records: RecordLine[] = [];
  private readonly slow: SlowSpan[] = [];
  private readonly highlights: Highlight[] = [];
  private readonly helps: HelpScene[];

  // ここから下は、書き進めるにつれて変わる
  private boards: PublicDay['boardsAtStart'];
  private ongoing: readonly HelpPair[];
  /** いま立っている場所 */
  private readonly at: Record<MemberId, Place>;

  /** 今日、工場にいる人 */
  private readonly present: readonly MemberId[];

  constructor(private readonly view: PublicDay) {
    this.present = MEMBERS.filter((m) => !view.away.includes(m));
    this.boards = view.boardsAtStart;
    this.ongoing = view.helpsAtStart;
    this.helps = view.helpsAtStart.map((pair) => this.sceneFromYesterday(pair));
    this.at = forEachMember((m) => this.baseOf(m));
  }

  write(checkedAt?: number): DayScript {
    const { view, legs, cues, cardChanges, lampChanges, records, highlights, helps } = this;
    const start = forEachMember((m) => standingPoint(this.at[m]));
    for (const action of view.actions) this.record(null, 0, actionLabel(action)!);
    if (view.check) {
      const { member, tick } = view.check;
      this.record(tick, checkedAt ?? tick, `${san(member)}を、近くで確かめた`);
    }
    for (const { helper, owner } of view.hours.flatMap((h) => find(h, 'cut_off'))) {
      const [gone, here] = view.away.includes(owner) ? [owner, helper] : [helper, owner];
      this.record(null, 0, `${san(gone)}が出張し、${san(here)}との助け合いは、いったん止まった`);
    }
    view.hours.forEach((hour, tick) => this.writeHour(hour, tick));

    return {
      day: view.day,
      legs,
      start,
      cues,
      cardChanges,
      lampChanges,
      records: records.sort((a, b) => a.at - b.at),
      slow: mergeSpans(this.slow),
      helps,
      highlights,
      end: Math.max(BALANCE.ticksPerDay, ...highlights.map((h) => h.to + FOCUS_OUT)),
    };
  }

  private writeHour(hour: PublicHour, tick: number): void {
    if (hour.retro) {
      this.holdRetro(hour.retro, tick);
      return;
    }
    const departures = find(hour, 'went_to_help');
    const now: Now = {
      tick,
      hour,
      kind: kindOf(hour, tick),
      departures,
      rings: find(hour, 'rang'),
      walkDone: tick + (departures.length ? WALK.doneIfHelp : WALK.done),
      arrivals: new Map(),
    };
    if (now.kind === 'meeting') this.holdMeeting(now);
    else if (now.kind === 'walk') this.walkAround(now);
    else this.stayAtDesks(now);

    this.changeCards(now);
    this.puzzle(now);
    this.ring(now);
    this.post(now);
    this.startHelps(now);
    this.finishHelps(now);
  }

  // ---- 過ごし方 ----

  private holdMeeting(now: Now): void {
    const { tick, hour } = now;
    const { meeting, people } = hour;
    const name = TOOL_NAME[meeting!];
    const place = this.view.tools.kanban[0] ?? 'meeting';
    for (const m of this.present) this.go(m, meetingPlace(place, m), tick, tick + MEETING.gathered);
    const span = { from: tick + MEETING.gathered, to: tick + MEETING.speakTo };
    const spoke = find(hour, 'spoke');
    for (const { member, issue, elsewhere } of spoke) {
      this.cues.push({ type: 'speech', ...span, member, issue, elsewhere });
      const words = elsewhere ? ELSEWHERE : issue?.text;
      if (words) this.record(tick, span.from, `${name}で、${san(member)}「${words}」`);
    }
    if (spoke.every((e) => !e.issue && !e.elsewhere))
      this.record(tick, span.from, `${name}は、全員が「順調です」`);
    for (const m of this.present) {
      if (leaves(now, m) && !rings(now, m)) continue;
      this.go(m, this.baseOf(m), tick + MEETING.speakTo, tick + MEETING.back);
      if (people[m].stoodUp && !this.isHelping(m) && !leaves(now, m))
        this.fidget(m, tick + MEETING.back, tick + MEETING.fidgetTo);
    }
  }

  private holdRetro(note: RetroNote, tick: number): void {
    for (const m of this.present) {
      this.go(m, meetingPlace('meeting', m), tick, tick + RETRO.gathered);
      this.go(m, this.baseOf(m), tick + RETRO.talkTo, tick + RETRO.back);
    }
    const span = { from: tick + RETRO.gathered, to: tick + RETRO.noteTo };
    this.cues.push({ type: 'retro', ...span, note });
    this.slow.push({ ...span, seconds: RETRO_SECONDS });
    const { issue, wish } = retroWords(note);
    const wanted = wish ? `。${wish.label}は、${wish.text}` : '';
    this.record(tick, span.from, `ふりかえりで、みんなで考えた課題は「${issue}」${wanted}`);
  }

  private walkAround({ tick, hour: { people }, walkDone, arrivals }: Now): void {
    for (const m of this.present) {
      if (this.isHelping(m)) continue;
      let from = tick;
      if (people[m].stoodUp) {
        // 前の時間まで人を助けていたら、まず自分の席へ戻る
        if (!isSamePlace(this.at[m], seatOf(m))) {
          this.go(m, seatOf(m), from, from + WALK.backFirst);
          from += WALK.backFirst;
        }
        this.fidget(m, from, from + WALK.fidget);
        from += WALK.fidget;
      }
      arrivals.set(m, this.walk(m, people[m].passed, from, walkDone));
    }
  }

  private stayAtDesks(now: Now): void {
    const { tick, hour } = now;
    this.present.forEach((m, i) => {
      const rang = rings(now, m);
      if (leaves(now, m) && !rang) return;
      this.go(m, this.baseOf(m), tick, tick + (rang ? DESK.backToRing : DESK.back));
      // 何人かが同時に立つと、そろって見えて不自然なので少しずらす
      const wait = 0.02 + i * 0.045;
      if (hour.people[m].stoodUp && !this.isHelping(m) && !leaves(now, m))
        this.fidget(m, tick + DESK.back + wait);
    });
  }

  // ---- 起きたこと ----

  private changeCards({ tick, hour, walkDone }: Now): void {
    for (const { during, member, spot, card } of find(hour, 'wrote')) {
      const at = {
        meeting: tick + MEETING.gathered,
        walk: walkDone,
        hourEnd: this.solvedTime(tick),
      }[during];
      this.cardChanges.push({ at, member, spot, card });
      const wasStuck = this.boards.some((b) => b.cards[member]?.status === 'stuck');
      // 会で話した分と、赤い札の書き直しは、記録に重ねて残さない
      if (during === 'walk' && card.status === 'stuck' && !wasStuck)
        this.record(tick, at, `${san(member)}が、札に「${card.issue!.text}」と書いた`);
      this.boards = boardsWith(this.boards, { spot, member, card });
    }
  }

  private puzzle({ tick, hour, arrivals }: Now): void {
    for (const { member, about, spot } of find(hour, 'puzzled')) {
      // 自分の席の横のボードなら、席に戻ってから見比べる
      const from = arrivals.get(member)?.get(spot) ?? tick + WALK.doneIfHelp;
      const to = Math.min(from + PUZZLED_HOURS, BALANCE.ticksPerDay);
      this.cues.push({ type: 'puzzled', from, to, member });
      this.record(tick, from, `${san(member)}が、${san(about)}の札の食い違いに首をかしげた`);
    }
  }

  private ring(now: Now): void {
    const { tick, kind, arrivals } = now;
    for (const { member, spot, issue } of now.rings) {
      // 通りがかりに鳴らすか、席の横で鳴らす
      const from =
        kind === 'walk'
          ? (arrivals.get(member)?.get(spot) ?? tick)
          : tick + { meeting: MEETING, desk: DESK }[kind].ring;
      this.cues.push({ type: 'ring', from, to: from + RING_HOURS, member, spot });
      this.lampChanges.push({ at: from, member, spot });
      const range = isHeardByAll(spot) ? '' : `（${rangeWords(spot).short}に聞こえる）`;
      this.record(tick, from, `${san(member)}が、${SPOT_NAME[spot]}のあんどんを鳴らした${range}「${issue.text}」`);
    }
    for (const { member } of find(now.hour, 'lamp_off'))
      this.lampChanges.push({ at: this.solvedTime(tick), member, spot: null });
  }

  private post({ tick, hour, kind }: Now): void {
    for (const { member, issue } of find(hour, 'posted')) {
      const from = tick + (kind === 'meeting' ? MEETING.back : POST.at);
      this.cues.push({ type: 'post', from, to: from + POST.hours, member, issue });
      this.record(tick, from, `${san(member)}が、チャットに「${issue.text}」と書いた`);
    }
  }

  private startHelps(now: Now): void {
    const { tick, kind, departures } = now;
    for (const { helper, owner } of departures) {
      const until = tick + HELP_ARRIVE[kind];
      // あんどんが鳴ったか、チャットに書かれたなら、気づくのはそのあと
      const heard = Math.max(
        0,
        ...this.cues.filter((c) => c.type === 'ring' || c.type === 'post').map((c) => c.from + 0.02),
      );
      const from = Math.max(until - HELP_TRAVEL - HELP_NOTICE, heard);
      const leaveAt = Math.max(until - HELP_TRAVEL, from + HELP_NOTICE / 2);
      const pair = { helper, owner };
      this.ongoing = [...this.ongoing, pair];
      if (this.isApart(pair)) {
        this.helpFromAfar(now, pair, Math.max(from, heard));
        continue;
      }
      this.go(helper, besideSeatOf(owner, helper), leaveAt, until);
      this.go(owner, seatOf(owner), from, until - 0.04);
      this.cues.push({ type: 'alert', from, to: until, member: helper });
      this.slow.push({ from: leaveAt, to: until, seconds: HELP_SECONDS });
      this.highlights.push({ from, to: until, pair, strength: 1 });
      const solvedAt = this.solvedTime(this.lastHelpTick(tick));
      this.helps.push({ ...pair, from, to: Infinity, leaveAt, arriveAt: until, solvedAt });
      this.record(tick, from, `${san(helper)}が、${san(owner)}のところへ行った`);
    }
  }

  /** どちらかが出張中なら、行き来はせず、それぞれの場所から話す */
  private helpFromAfar({ tick }: Now, pair: HelpPair, from: number): void {
    const { helper, owner } = pair;
    const to = from + HELP_TRAVEL;
    for (const m of this.present.filter((p) => isInPair(pair, p))) {
      this.go(m, seatOf(m), from, to);
      this.cues.push({ type: 'alert', from, to, member: m });
    }
    this.highlights.push({ from, to, pair, strength: 0.6 });
    const solvedAt = this.solvedTime(this.lastHelpTick(tick));
    this.helps.push({ ...pair, from, to: Infinity, leaveAt: null, arriveAt: to, solvedAt });
    const text = this.view.away.includes(helper)
      ? `${san(helper)}が、出張先から${san(owner)}の相談に乗った`
      : `${san(helper)}が、出張中の${san(owner)}の相談に乗った`;
    this.record(tick, from, text);
  }

  private finishHelps({ tick, hour }: Now): void {
    for (const { helper, owner } of find(hour, 'solved_together')) {
      const from = this.solvedTime(tick);
      const pair = { helper, owner };
      const members = [helper, owner].filter((m) => this.present.includes(m));
      this.cues.push({ type: 'solved', from, to: from + SOLVED_HOURS, members });
      this.highlights.push({
        from: from - FOCUS_IN,
        to: from + SOLVED_HOURS / 2,
        pair,
        strength: 0.6,
      });
      // 自走は、結果の自走度と同じく、解けた日に手を加えていないかで決める
      const words = `${san(owner)}の困りごとが、${san(helper)}と一緒に解けた`;
      this.record(tick, from, words, !this.view.operated);
      this.ongoing = this.ongoing.filter((h) => !isSamePair(h, pair));
      this.helps.findLast((h) => isSamePair(h, pair))!.to = from;
    }
  }

  /** tick の時間に始めた助け合いの、終わりの1時間。ふりかえりの時間は止まるので、数えない */
  private lastHelpTick(tick: number): number {
    let last = tick;
    for (let left = BALANCE.helpHours - 1; left > 0; left--)
      do last++;
      while (this.view.hours[last]?.retro);
    return last;
  }

  /** その時間に解けるときの時刻。翌日の9時台なら、朝会があるかどうかで決める */
  private solvedTime(tick: number): number {
    const { hours, tools } = this.view;
    const hour = hours[tick];
    const hasMeeting = hour ? hour.meeting : tools.standup;
    return tick + SOLVED_AT[hasMeeting ? 'meeting' : 'usual'];
  }

  /** 前の日から続いている助け合い */
  private sceneFromYesterday(pair: HelpPair): HelpScene {
    const solvedTick = this.view.hours.findIndex((h) =>
      find(h, 'solved_together').some((e) => isSamePair(e, pair)),
    );
    return {
      ...pair,
      from: 0,
      to: Infinity,
      leaveAt: null,
      arriveAt: solvedTick - (BALANCE.helpHours - 1) + HELP_ARRIVE.walk,
      solvedAt: this.solvedTime(solvedTick),
    };
  }

  // ---- 動き ----

  /** 用事がないときにいる場所。助け合いの最中は相手の席の横 */
  private baseOf(member: MemberId): Place {
    if (this.view.away.includes(member)) return outsidePlace(member);
    const helping = this.ongoing.find((h) => h.helper === member && !this.isApart(h));
    return helping ? besideSeatOf(helping.owner, member) : seatOf(member);
  }

  /** どちらかが出張中で、離れているか */
  private isApart({ helper, owner }: HelpPair): boolean {
    return this.view.away.some((m) => m === helper || m === owner);
  }

  private isHelping(member: MemberId): boolean {
    return this.ongoing.some((h) => isInPair(h, member));
  }

  private record(tick: number | null, at: number, text: string, selfRun = false): void {
    this.records.push({ at, tick, text, selfRun });
  }

  private go(member: MemberId, to: Place, from: number, until: number): void {
    if (isSamePlace(this.at[member], to)) return;
    this.legs[member].push({ from, to: until, points: route(this.at[member], to) });
    this.at[member] = to;
  }

  private fidget(member: MemberId, from: number, until = from + FIDGET_HOURS): void {
    this.legs[member].push({ from, to: until, points: fidgetPath(member) });
  }

  /** passed の場所を回る。ボードには最後に寄り、書いた札をそのまま見られるようにする */
  private walk(
    member: MemberId,
    passed: readonly SpotId[],
    from: number,
    until: number,
  ): Arrivals {
    const arrivals = new Map<SpotId, number>();
    if (passed.length === 0) {
      this.stroll(member, from, until);
      return arrivals;
    }
    const { stops, lengths, total } = this.shortestRound(member, passed);
    const moving = until - from - PAUSE * stops.length;
    const pace = Math.max(EASY_PACE, total / moving);
    let time = from;
    stops.forEach(({ spot, place }, i) => {
      const arrive = time + lengths[i]! / pace;
      this.go(member, place, time, arrive);
      if (spot) arrivals.set(spot, arrive);
      time = arrive + PAUSE;
    });
    return arrivals;
  }

  /** どこにも寄らずに、廊下を少し歩いて戻る */
  private stroll(member: MemberId, from: number, until: number): void {
    const [turn, seat] = [strollPlace(member), seatOf(member)];
    const points = [...route(this.at[member], turn), ...route(turn, seat).slice(1)];
    this.legs[member].push({ from, to: until, points });
    this.at[member] = seat;
  }

  /** いちばん短い回り方。ボードのない場所を先に、左右どちらかの端から順に回る */
  private shortestRound(member: MemberId, passed: readonly SpotId[]) {
    const { kanban } = this.view.tools;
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
        const stops: { spot: SpotId | null; place: Place }[] = [
          ...order.map((spot) => ({ spot, place: frontOf(spot, member) })),
          ...ownBoard,
        ];
        const places = [this.at[member], ...stops.map((s) => s.place)];
        const lengths = places.slice(1).map((p, i) => lengthOf(route(places[i]!, p)));
        return { stops, lengths, total: lengths.reduce((a, b) => a + b, 0) };
      })
      .sort((a, b) => a.total - b.total);
    return shortest!;
  }
}
