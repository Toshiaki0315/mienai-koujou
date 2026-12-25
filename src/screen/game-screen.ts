// 朝、昼、夕方を通して使う画面（SPEC.md 7.1 から 7.5）。
// 受け取るのは、見せてよい形にしたものだけ。結果を計算したり変えたりはしない。

import { BALANCE, forEachMember, isFriday, MEMBERS } from '../sim/balance';
import type { CheckReport, MemberId, MorningAction, SpotId, ToolId } from '../sim/types';
import { announceIncident, situationNotes } from './briefing';
import { openCheckDialog } from './check-dialog';
import { describeCheck } from './check-words';
import { button, el, primaryButton, setText } from './dom';
import { moodCalendar } from './mood-calendar';
import { footprintsOf, withFades, type BoardView } from './evening';
import { eveningNote } from './evening-note';
import { NO_GUESS, type Guess } from './clues';
import { guessPanel } from './guess';
import { cameraAt } from './camera';
import { besideSeatOf, outsidePlace, SEAT, standingPoint } from './layout';
import {
  actionAt,
  actionWithoutSpot,
  isSamePick,
  needsSpot,
  pickKey,
  placedSpots,
  spotsFor,
  startHint,
  withoutAction,
  type Pick,
} from './morning';
import { advance, DAY_END, FrameClock, type Speed } from './playback';
import {
  boardsAfter,
  lampsAfter,
  toolsAfter,
  type Lamp,
  type PublicDay,
  type PublicMorning,
  type PublicSituation,
  type PublicTools,
} from './public-day';
import {
  boardsAt,
  cuesAt,
  focusAt,
  helpAround,
  knotsAt,
  lampsAt,
  poseAt,
  trailsAt,
  type Cue,
  type DayScript,
  type Pose,
} from './script';
import { boardSections, recordItem, section, retroSummary, toolChooser, toolList } from './side';
import { playNoticeSound, playSolvedSound } from './sound';
import { Stage } from './stage';
import { writeScript } from './write-script';
import {
  actionPlan,
  hourLabel,
  san,
  SPOT_NAME,
  TOOL_NAME,
  weekdayOf,
  weekName,
  weekOf,
} from './words';

/** 1日のうちの最後の時刻。これより先は、見せ場を見終わるための余韻 */
const LAST_MOMENT = DAY_END - 1e-6;

/** 記録のいちばん下を見ているとみなす、残りの長さ（px）。1行に満たないずれは、読み返しではない */
const NEAR_END = 16;

/** 人も、合図も、助け合いの見せ場もない床 */
const EMPTY_FLOOR = {
  poses: null,
  footprints: null,
  cues: [],
  focus: null,
  trails: [],
  knots: [],
};

interface Morning {
  name: 'morning';
  view: PublicMorning;
  /** 場所を選んでいる途中のボタン */
  picking: Pick | null;
  /** 今朝することに選んだ操作。選んだ順 */
  actions: MorningAction[];
  /** 場所を選べるように、画面を床まで戻したか */
  cameBack: boolean;
  /** 説明を開いてある場 */
  opened: Set<ToolId>;
  onStart(actions: readonly MorningAction[]): void;
}

export interface DayHandlers {
  /** 近くで確かめる。確かめたことが入った、その日の見せ方も返す */
  onCheck(member: MemberId, tick: number): { view: PublicDay; report: CheckReport };
  onEvening(): void;
}

interface Day extends DayHandlers {
  name: 'day';
  view: PublicDay;
  script: DayScript;
  time: number;
}

interface Evening {
  name: 'evening';
  view: PublicDay;
  script: DayScript;
}

export class GameScreen {
  readonly root = el('main', 'game');
  private readonly days = el('ol', 'days');
  private readonly clock = el('strong');
  private readonly remaining = el('span', 'remaining');
  /** 続けて遊んでいるときの、何期目か */
  private readonly term = el('span', 'term');
  private readonly controls = el('div', 'controls');
  private readonly tools = el('div');
  /** 工場の課題と、2週目の出来事 */
  private readonly situation = el('div', 'situation-notes');
  private readonly cards = el('div', 'cards');
  private readonly records = el('ol', 'records');
  private readonly recordSection = section('今日の記録', this.records);
  private readonly stage = new Stage(
    () => this.render(),
    (member) => this.askToCheck(member),
  );
  private readonly pauseButton = button('一時停止', () => this.setPaused(!this.paused));
  private readonly speedButton = button('2倍速', () => this.setSpeed(this.speed === 1 ? 2 : 1));
  private readonly skipButton = button('夕方まで飛ばす', () => this.skipToEvening());
  private readonly checkHint = el('p', 'hint');

  private phase: Morning | Day | Evening | null = null;
  private paused = false;
  private speed: Speed = 1;
  private readonly frameClock = new FrameClock();
  private nextFrame = 0;
  /** 今日、近くで確かめた時刻 */
  private checkedAt: number | undefined;
  private shownBoard = '';
  /** 記録がまとめて増えるところか。読み上げの順番待ちをふさがないように、そのあいだは知らせない */
  private addsInBulk = false;

  constructor() {
    this.speedButton.setAttribute('aria-pressed', 'false');
    const clock = el('p', 'clock');
    clock.append(this.clock, this.remaining);
    const header = el('header', 'bar');
    const title = el('h1', '', '見えない工場');
    title.append(this.term);
    header.append(title, this.days, clock);
    this.records.setAttribute('aria-live', 'polite');
    const side = el('aside', 'side');
    side.append(this.tools, this.situation, this.cards, this.recordSection);
    this.root.append(header, this.stage.root, this.controls, side);
  }

  // ---- 朝 ----

  showMorning(view: PublicMorning, onStart: Morning['onStart']): void {
    this.phase = {
      name: 'morning',
      view,
      picking: null,
      actions: [],
      cameBack: false,
      opened: new Set(),
      onStart,
    };
    this.root.dataset.phase = 'morning';
    this.stage.allowPeople(false);
    this.stage.describe('朝の工場の床。場を置く場所を選べます');
    this.showDate(view);
    this.showSituation(view);
    this.showRecords([]);
    this.recordSection.hidden = true;
    this.updateMorning();
    this.focusStart();
    if (view.incident && view.day === BALANCE.incident.day)
      announceIncident(this.root, view.incident, view.term, () => this.focusStart());
  }

  /** 1日を始めるボタンに戻す。操作を選び終えたら、すぐ始められるようにする */
  private focusStart(): void {
    this.controls.querySelector('button')?.focus();
  }

  private updateMorning(): void {
    const { phase } = this;
    if (phase?.name !== 'morning') return;
    const { view, picking, actions } = phase;
    const { tools, lamps } = afterMorning(view, actions);
    const left = view.limit - actions.length;
    const add = (action: MorningAction) => {
      phase.actions = [...actions, action];
      phase.picking = null;
      this.updateMorning();
      this.focusStart();
    };

    this.tools.replaceChildren(
      ...(view.lastRetro ? [retroSummary(view.lastRetro, view.day)] : []),
      section(
        left ? `今朝の場（あと${left}つ変えられます）` : '今朝の場（変えられるのは、ここまでです）',
        toolChooser({
          day: view.day,
          tools,
          lamps,
          chosen: actions,
          picking,
          hasRoom: left > 0,
          opened: phase.opened,
          onPoint: (spot) => this.stage.markSpot(spot ?? phase.picking?.from ?? null),
          onChoose: (pick) => {
            const action = actionWithoutSpot(pick);
            if (action) {
              add(action);
              return;
            }
            phase.picking = isSamePick(picking, pick) ? null : pick;
            this.updateMorning();
            // 場所のボタンは床の上にあり、一覧からは遠い。選び始めたら、そこへ移す
            if (phase.picking) this.stage.focusSpots();
            else this.focusPick(pick);
          },
        }),
      ),
    );

    const placing = picking && needsSpot(picking);
    // 狭い画面では、場を選ぶ欄が床より下にある。場所を選ぶときは、床が見えるところまで戻す
    phase.cameBack = Boolean(placing) && (phase.cameBack || this.stage.root.getBoundingClientRect().top < 0);
    if (placing) this.stage.root.scrollIntoView({ block: 'nearest' });
    this.stage.markSpot(picking?.from ?? null);
    if (placing)
      this.stage.showSpots(placing, spotsFor(tools, placing), (spot) => add(actionAt(picking!, spot)));
    else this.stage.showPlaced(placedSpots(tools), (spot) => this.goToRow(spot));

    const start = primaryButton(actions.length ? 'これで始める' : 'このまま始める', () =>
      phase.onStart(actions),
    );
    const stopPicking = button('場所を選ぶのをやめる', () => {
      phase.picking = null;
      this.updateMorning();
      this.focusPick(picking!);
    });
    // 一覧が長くても、残りの数と始めるボタンを見失わないように、ひとまとめにして画面に残す
    const bar = el('div', 'start-bar');
    bar.append(
      start,
      ...(placing ? [stopPicking] : []),
      el('p', 'hint', startHint(placing, phase.cameBack, left, actions.length)),
    );
    this.controls.replaceChildren(
      bar,
      ...(actions.length ? [this.planList(phase)] : []),
      moodCalendar(view.moods, view.day),
    );
    this.render();
  }

  /** 一覧を作り直したあとで、場所を選びかけたボタンに戻す */
  private focusPick(pick: Pick): void {
    this.tools
      .querySelector<HTMLElement>(`[data-pick='${pickKey(pick)}']`)
      ?.focus({ preventScroll: true });
  }

  /** 床の上の場を押したら、一覧のその行へ移る */
  private goToRow(spot: SpotId): void {
    const row = this.tools.querySelector<HTMLElement>(`[data-spot='${spot}']`);
    row?.scrollIntoView({ block: 'center' });
    row?.focus({ preventScroll: true });
  }

  /** 今朝することに選んだ操作。1つずつ取り消せる */
  private planList(phase: Morning): HTMLElement {
    const { view, actions } = phase;
    const list = el('ul', 'plans');
    list.append(
      ...actions.map((action, i) => {
        const item = el('li');
        const plan = actionPlan(action)!;
        const cancel = button('取り消す', () => {
          phase.actions = withoutAction(view.tools, actions, i);
          phase.picking = null;
          this.updateMorning();
          this.focusStart();
        });
        cancel.setAttribute('aria-label', `「${plan}」を取り消す`);
        item.append(el('span', '', plan), cancel);
        return item;
      }),
    );
    return list;
  }

  // ---- 昼 ----

  /** 1日を始めから再生する。夕方になったら onEvening を呼ぶ */
  playDay(view: PublicDay, handlers: DayHandlers): void {
    this.phase = { name: 'day', view, script: writeScript(view), time: 0, ...handlers };
    this.root.dataset.phase = 'day';
    this.frameClock.reset();
    this.checkedAt = undefined;
    this.addsInBulk = false;
    this.stage.hideSpots();
    this.stage.markSpot(null);
    this.stage.allowPeople(true);
    this.stage.describe(`昼の工場の床。${MEMBERS.length}人の動きが見えます`);
    this.showDate(view);
    this.showSituation(view);
    this.showTools(view.tools);
    this.recordSection.hidden = false;
    this.showRecords([]);
    setText(this.checkHint, '人を押すと、近くで確かめられます（1日1人まで）');
    this.controls.replaceChildren(
      this.pauseButton,
      this.speedButton,
      this.skipButton,
      this.checkHint,
    );
    this.setPaused(false);
    this.render();
    // 朝のボタンがなくなるので、昼の最初のボタンへ移す
    this.pauseButton.focus({ preventScroll: true });
    cancelAnimationFrame(this.nextFrame);
    this.nextFrame = requestAnimationFrame(this.frame);
  }

  /** 昼のあいだだけ、画面を描き直すたびに呼ばれる */
  private readonly frame = (now: number): void => {
    const { phase } = this;
    if (phase?.name !== 'day') return;
    this.nextFrame = requestAnimationFrame(this.frame);
    const seconds = this.frameClock.measure(now);
    if (this.paused) return;

    const before = phase.time;
    phase.time = advance(phase.script.slow, before, seconds, this.speed, phase.script.end);
    const starts = (type: Cue['type']) =>
      phase.script.cues.some((c) => c.type === type && before < c.from && c.from <= phase.time);
    if (starts('alert')) playNoticeSound();
    if (starts('solved')) playSolvedSound();
    this.addsInBulk = false;
    this.render();
    if (phase.time >= phase.script.end) phase.onEvening();
  };

  private skipToEvening(): void {
    const { phase } = this;
    if (phase?.name !== 'day') return;
    phase.time = DAY_END;
    this.addsInBulk = true;
    this.render();
    phase.onEvening();
  }

  private setPaused(paused: boolean): void {
    this.paused = paused;
    setText(this.pauseButton, paused ? '再開' : '一時停止');
  }

  private setSpeed(speed: Speed): void {
    this.speed = speed;
    this.speedButton.setAttribute('aria-pressed', String(speed === 2));
  }

  private askToCheck(member: MemberId): void {
    const { phase } = this;
    if (phase?.name !== 'day' || phase.view.check) return;
    const wasPaused = this.paused;
    this.setPaused(true);
    const check = () => {
      // 終わりぎわの見せ場を見ているあいだは、まだ17時台
      const time = Math.min(phase.time, LAST_MOMENT);
      const { view, report } = phase.onCheck(member, Math.floor(time));
      const lines = describeCheck(report, helpAround(phase.script, member, time));
      // 動きは変わらない。記録に確かめたことが加わり、この日は「自走」に数えなくなる
      phase.view = view;
      this.checkedAt = time;
      phase.script = writeScript(view, time);
      this.stage.allowPeople(false);
      setText(this.checkHint, `今日は、${san(member)}を近くで確かめました`);
      this.addsInBulk = true;
      this.showRecords([]);
      this.render();
      return { lines, face: report.trustLevel };
    };
    openCheckDialog(this.root, member, check, () => {
      this.setPaused(wasPaused);
      this.pauseButton.focus();
    });
  }

  // ---- 夕方 ----

  /** 金曜の夕方だけ、見立てを聞く。選ばなくても、そのまま進める */
  showEvening(
    view: PublicDay,
    nextLabel: string,
    onNext: (guess: Guess) => void,
  ): void {
    this.phase = { name: 'evening', view, script: writeScript(view, this.checkedAt) };
    this.root.dataset.phase = 'evening';
    this.stage.allowPeople(false);
    const footprints = footprintsOf(view);
    const spoken = (Object.keys(footprints) as SpotId[]).flatMap((spot) => {
      const passed = MEMBERS.filter((m) => footprints[spot][m]);
      const counts = passed.map((m) => `${san(m)}${footprints[spot][m]}回`);
      return passed.length ? [`${SPOT_NAME[spot]}は、${counts.join('、')}`] : [];
    });
    this.stage.describe(`夕方の工場の床。今日の足あと。${spoken.join('。')}`);
    this.showTools(view.tools, lampsAt(view, this.phase.script, DAY_END));
    let guess = NO_GUESS;
    const next = primaryButton(nextLabel, () => onNext(guess));
    const { count, text } = eveningNote(view);
    const note = el('p', 'evening-note');
    note.append(el('b', '', `今日の助け合い　${count}件`), text);
    const retro = view.hours.find((h) => h.retro)?.retro;
    const isLastOfWeek = isFriday(view.day);
    const panel = guessPanel((chosen) => (guess = chosen));
    this.controls.replaceChildren(
      ...(isLastOfWeek ? [panel] : []),
      next,
      note,
      el('p', 'hint', '足あと1つが、その場所の前を1回通ったしるしです'),
      ...(retro ? [retroSummary({ day: view.day, note: retro }, view.day)] : []),
      ...(isLastOfWeek ? [moodCalendar(view.moods, view.day)] : []),
    );
    this.render();
    // 見立てを読み飛ばして進まないように、金曜は選ぶところから始める
    (isLastOfWeek ? panel.querySelector('button')! : next).focus({ preventScroll: true });
  }

  // ---- 共通 ----

  private showDate({ term, day }: PublicMorning | PublicDay): void {
    this.days.replaceChildren(
      ...Array.from({ length: BALANCE.days }, (_, i) => {
        const item = el('li', i + 1 < day ? 'past' : '', weekdayOf(i + 1));
        if (i + 1 === day) item.setAttribute('aria-current', 'date');
        return item;
      }),
    );
    setText(this.remaining, `今日を入れて、あと${BALANCE.days - day + 1}日`);
    setText(this.term, term === 1 ? '' : `第${term}期 ${weekName(term, weekOf(day))}`);
  }

  private showSituation(view: PublicSituation): void {
    this.situation.replaceChildren(...situationNotes(view));
    this.stage.showAway(view.away);
  }

  /** 昼は灯りがついたり消えたりするので、床の絵と記録だけで示す */
  private showTools(tools: PublicTools, lamps: readonly Lamp[] = []): void {
    this.tools.replaceChildren(section('置いてある場', toolList(tools, lamps)));
  }

  private render(): void {
    if (this.phase?.name === 'morning') this.renderMorning(this.phase);
    else if (this.phase) this.renderDay(this.phase);
  }

  /** 選んだ操作を、始める前に床の上で見せる */
  private renderMorning({ view, actions }: Morning): void {
    const placed = actions.reduce(boardsAfter, view.boards);
    const boards = withFades(placed, { day: view.day, tick: 0 });
    setText(this.clock, `${weekdayOf(view.day)}曜 朝`);
    const { tools, lamps } = afterMorning(view, actions);
    this.stage.draw({
      ...tools,
      ...EMPTY_FLOOR,
      lamps,
      poses: morningPoses(view),
      boards,
      time: 0,
    });
    this.showBoards(boards);
  }

  private renderDay(phase: Day | Evening): void {
    const { view, script } = phase;
    const isEvening = phase.name === 'evening';
    const time = isEvening ? DAY_END : phase.time;
    const tick = isEvening ? DAY_END : Math.floor(Math.min(time, LAST_MOMENT));
    const boards = withFades(boardsAt(view, script, time), { day: view.day, tick });
    const cues = cuesAt(script, time);
    const speeches = cues.filter(
      (c) => c.type === 'speech' || c.type === 'post' || c.type === 'retro',
    );
    setText(this.clock, `${weekdayOf(view.day)}曜 ${isEvening ? '夕方' : hourLabel(tick)}`);
    const lamps = lampsAt(view, script, time);
    const floor = { ...view.tools, ...EMPTY_FLOOR, boards, lamps, time };
    if (isEvening) this.stage.draw({ ...floor, footprints: footprintsOf(view) }, speeches);
    else
      this.stage.draw(
        {
          ...floor,
          poses: forEachMember((m) => poseAt(script, m, time)),
          cues,
          focus: focusAt(script, time),
          trails: trailsAt(script, time),
          knots: knotsAt(script, time),
        },
        speeches,
        cameraAt(script, time),
      );
    this.showBoards(boards);
    this.showRecords(script.records.filter((r) => r.at <= time));
  }

  private showBoards(boards: readonly BoardView[]): void {
    const isBrief = this.phase?.name === 'morning';
    const key = JSON.stringify([isBrief, boards]);
    if (key === this.shownBoard) return;
    this.shownBoard = key;
    this.cards.replaceChildren(...boardSections(boards, isBrief));
  }

  /**
   * 記録は増えるだけなので、足りない分を足す。空を渡せば消える。
   * いちばん下を見ていれば、新しい行を追う。前の行を読み返しているあいだは、動かさない
   */
  private showRecords(lines: DayScript['records']): void {
    if (lines.length < this.records.childElementCount) this.records.replaceChildren();
    const { scrollTop, clientHeight, scrollHeight } = this.records;
    const isAtEnd = scrollHeight - scrollTop - clientHeight < NEAR_END;
    const added = lines.slice(this.records.childElementCount);
    if (added.length === 0) return;
    this.records.setAttribute('aria-live', this.addsInBulk ? 'off' : 'polite');
    const items = added.map(recordItem);
    // 1行だけ増えたときは、今起きたこととして目立たせる。まとめて増えるのは、作り直したとき
    if (items.length === 1) items[0]!.classList.add('new');
    this.records.append(...items);
    if (isAtEnd) this.records.scrollTop = this.records.scrollHeight;
  }
}

/** 選んだ操作を、した順に当てはめた、置いてある場と灯り */
function afterMorning(view: PublicMorning, actions: Morning['actions']) {
  let { tools, lamps } = view;
  for (const action of actions) {
    lamps = lampsAfter(lamps, tools, action);
    tools = toolsAfter(tools, action);
  }
  return { tools, lamps };
}

/** 朝は自分の席から始まる。前の日から助け合いが続いていれば、相手の席の横。出張中なら、床の外 */
const morningPoses = ({ helps, away }: PublicMorning): Record<MemberId, Pose> =>
  forEachMember((member) => {
    const isAway = (m: MemberId) => away.includes(m);
    const help = helps.find((h) => h.helper === member && !isAway(h.owner));
    const place = isAway(member) ? outsidePlace(member) : help && besideSeatOf(help.owner, member);
    const point = place ? standingPoint(place) : SEAT[member];
    return { point, moving: false, facing: 0 };
  });
