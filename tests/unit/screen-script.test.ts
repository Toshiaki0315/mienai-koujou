// 昼の再生が DayLog と合っていることの見張り（SPEC.md 7.2、7.4）

import { describe, expect, test } from 'vitest';
import { getResult } from '../../src/sim';
import { BALANCE, isHeardByAll, MEMBERS, OWN_SPOT } from '../../src/sim/balance';
import type { DayLog, GameState, MemberId, MorningAction, SpotId } from '../../src/sim/types';
import {
  besideSeatOf,
  frontOf,
  heardArea,
  SEAT,
  SPOT,
  standingPoint,
  type Point,
} from '../../src/screen/layout';
import { advance, DAY_END, HELP_SECONDS, RETRO_SECONDS } from '../../src/screen/playback';
import { publicDay } from '../../src/screen/public-day';
import { boardsAt, poseAt, type DayScript } from '../../src/screen/script';
import { writeScript } from '../../src/screen/write-script';
import { PLAYERS, playThrough } from '../acceptance/players';
import { CROWDED, playActions, REAL_FACTORIES } from './helpers';

const SPOTS = Object.keys(SPOT) as SpotId[];
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

const STANDUP: MorningAction = { type: 'place', tool: 'standup' };
const board = (spot: SpotId): MorningAction => ({ type: 'place', tool: 'kanban', spot });
const andon = (spot: SpotId): MorningAction => ({ type: 'place', tool: 'andon', spot });
const seeds = [1, 2, 3, 4, 5, 6, 7, 8];

/** 段階2の2通りに加えて、場と場所のいろいろな組み合わせ */
const GAMES: [string, GameState[]][] = [
  ['操作なし', seeds.map((s) => playActions(s, {}))],
  ['朝会と、給茶機のかんばん', seeds.map((s) => playActions(s, { 1: STANDUP, 2: board('tea') }))],
  ['3つとも', seeds.map((s) => playThrough(PLAYERS.everything, s))],
  ['毎日動かす', seeds.map((s) => playThrough(PLAYERS.mover, s))],
  ['席の横', seeds.map((s) => playActions(s, { 1: board('line'), 2: andon('itdesk') }))],
  ['上の列', seeds.map((s) => playActions(s, { 1: board('lab'), 2: andon('meeting'), 3: STANDUP }))],
  ...Object.entries(CROWDED).map(([name, actions]): [string, GameState[]] => [
    name,
    seeds.map((s) => playActions(s, actions)),
  ]),
  ['課題と出来事のある工場', REAL_FACTORIES.slice(0, 15)],
];

interface Played {
  log: DayLog;
  script: DayScript;
  state: GameState;
}
const daysOf = (states: GameState[]): Played[] =>
  states.flatMap((state) =>
    state.history.map((log) => ({ log, state, script: writeScript(publicDay(state, log.day)) })),
  );

/** その1時間に通った位置。0.01時間ごとに調べる */
const pathIn = (script: DayScript, member: MemberId, tick: number) =>
  Array.from({ length: 100 }, (_, i) => poseAt(script, member, tick + i / 100).point);

describe.each(GAMES)('%s', (_, states) => {
  const days = daysOf(states);

  test('歩く時間には、passed の場所の前にだけ立ち、ほかの場所には近づかない', () => {
    for (const { log, script, state } of days)
      for (const tick of BALANCE.walkTicks)
        for (const m of MEMBERS) {
          // ふりかえりの日の17時台は、歩かずに会議室へ集まる
          if (publicDay(state, log.day).hours[tick]!.retro) continue;
          const path = pathIn(script, m, tick);
          for (const spot of SPOTS) {
            if (spot === OWN_SPOT[m]) continue;
            const nearest = Math.min(
              ...path.map((p) => distance(p, standingPoint(frontOf(spot, m)))),
            );
            const where = `${log.day}日目 ${tick} ${m} ${spot}`;
            if (log.ticks[tick]!.members[m].passed.includes(spot))
              expect(nearest, where).toBeLessThan(0.05);
            else expect(nearest, where).toBeGreaterThanOrEqual(1);
          }
        }
  });

  test('動きは途切れない。前の動きが終わった位置から、次の動きが始まる', () => {
    for (const { script } of days)
      for (const m of MEMBERS) {
        let at = script.start[m];
        let time = 0;
        for (const leg of script.legs[m]) {
          expect(leg.from).toBeGreaterThanOrEqual(time - 1e-9);
          expect(leg.to).toBeGreaterThan(leg.from);
          expect(distance(leg.points[0]!, at)).toBeLessThan(1e-9);
          at = leg.points.at(-1)!;
          time = leg.to;
        }
        expect(time).toBeLessThanOrEqual(DAY_END + 1e-9);
      }
  });

  test('席を立つしぐさは、stoodUp の時間にだけ出る（助け合いの最中は出さない）', () => {
    for (const { log, script } of days)
      log.ticks.forEach(({ members, events }, tick) => {
        for (const m of MEMBERS) {
          // 歩く時間は、席を立つ、歩く、助けに行く、の順に動く
          const leavesAfterWalk =
            BALANCE.walkTicks.some((t) => t === tick) &&
            events.some((e) => e.type === 'help_started' && (e.helper === m || e.owner === m));
          const fidgets = script.legs[m].filter(
            (l) =>
              l.from >= tick &&
              l.from < tick + 1 &&
              l.points.length > 2 &&
              l.points.every((p) => distance(p, SEAT[m]) < 1.2),
          );
          const isFree = members[m].activity !== 'help' || leavesAfterWalk;
          const expected = members[m].stoodUp && isFree ? 1 : 0;
          expect(fidgets.length, `${log.day}日目 ${tick} ${m}`).toBe(expected);
        }
      });
  });

  test('助け合いの2人は、行ってから解けるまで、相手の席に並んでいる', () => {
    for (const { log, script, state } of days) {
      const view = publicDay(state, log.day);
      const starts = log.ticks.flatMap(({ events }, tick) =>
        events.flatMap((e) =>
          // 出張中の人とは、離れたまま助け合う。そのときの様子は screen-factory.test.ts で確かめる
          e.type === 'help_started' && !view.away.some((m) => m === e.helper || m === e.owner)
            ? [{ ...e, tick }]
            : [],
        ),
      );
      const helps = script.helps.filter((h) => h.leaveAt !== null);
      expect(helps.map(({ helper, owner }) => [helper, owner])).toEqual(
        starts.map(({ helper, owner }) => [helper, owner]),
      );
      starts.forEach(({ helper, owner }, i) => {
        const { arriveAt, solvedAt } = helps[i]!;
        for (const time of [arriveAt, arriveAt + 0.7, solvedAt]) {
          if (time > DAY_END) continue;
          // 助け合いの最中でも、会には全員が出る。解けるのは、席に戻ってから
          if (time > solvedAt) continue;
          const hour = view.hours[Math.floor(time)];
          const inMeeting =
            (hour?.meeting && time % 1 < 0.8) || (hour?.retro && time % 1 < 0.9);
          if (inMeeting) continue;
          const beside = standingPoint(besideSeatOf(owner, helper));
          expect(distance(poseAt(script, helper, time).point, beside)).toBeLessThan(0.01);
          expect(distance(poseAt(script, owner, time).point, SEAT[owner])).toBeLessThan(0.01);
        }
      });
    }
  });

  test('その日の終わりに見えているボードは、書かれた札と同じ', () => {
    for (const state of states) {
      const view = publicDay(state, BALANCE.days);
      const boards = boardsAt(view, writeScript(view), DAY_END);
      expect(boards.map((b) => b.spot)).toEqual(state.tools.kanban.map((b) => b.spot));
      state.tools.kanban.forEach(({ cards }, i) => {
        const shown = boards[i]!.cards;
        for (const m of MEMBERS) {
          const { status, cardsDone, updatedAt } = cards[m] ?? {};
          if (!cards[m]) expect(shown[m]).toBeNull();
          else expect(shown[m]).toMatchObject({ status, cardsDone, updatedAt });
          expect(Boolean(shown[m]?.issue)).toBe(Boolean(cards[m]?.blockId));
        }
      });
    }
  });
});

test('あんどんの音を見せる広さは、聞こえる人のいる所と合う', () => {
  for (const spot of SPOTS) {
    const { x, y, w, h } = heardArea(spot);
    const isInside = (p: Point) => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
    // 前に立つ人は、いつも聞こえる
    for (const m of MEMBERS) expect(isInside(standingPoint(frontOf(spot, m))), `${spot} ${m}`).toBe(true);
    for (const m of MEMBERS)
      expect(isInside(SEAT[m]), `${spot} ${m}の席`).toBe(isHeardByAll(spot) || OWN_SPOT[m] === spot);
    for (const other of SPOTS)
      expect(isInside(SPOT[other]), `${spot} ${other}`).toBe(isHeardByAll(spot) || other === spot);
  }
});

describe('朝会と夕会での発言', () => {
  test('別のボードにだけ書いた人は、そう言う。困りごとの中身は、吹き出しにも記録にも出さない', () => {
    let count = 0;
    for (const { log, script } of daysOf(GAMES.flatMap(([, states]) => states))) {
      const events = log.ticks.flatMap((t) => t.events);
      const left = events.filter((e) => e.type === 'said_elsewhere');
      const speeches = script.cues.filter((c) => c.type === 'speech' && c.elsewhere);
      expect(speeches.map((c) => c.type === 'speech' && [c.member, c.issue])).toEqual(
        left.map((e) => [e.owner, null]),
      );
      expect(script.records.filter((r) => r.text.includes('別のボードに書きました'))).toHaveLength(left.length);
      count += left.length;
    }
    expect(count).toBeGreaterThan(10);
  });
});

describe('自走の印', () => {
  test('朝に操作した日には付かず、見守った日に解けた助け合いに付く', () => {
    const state = playActions(1, { 1: STANDUP, 2: board('tea') });
    const marks = daysOf([state]).flatMap(({ log, script }) =>
      script.records.filter((r) => r.text.includes('と一緒に解けた')).map((r) => [log.day, r.selfRun]),
    );
    expect(marks.length).toBeGreaterThan(5);
    for (const [day, selfRun] of marks) expect(selfRun).toBe(Number(day) > 2);
  });

  test('日をまたぐ助け合いがあっても、印の数は、結果の自走度と合う', () => {
    let overnight = 0;
    for (const state of [...GAMES.flatMap(([, states]) => states), ...REAL_FACTORIES]) {
      const scripts = daysOf([state]).map(({ script }) => script);
      const marks = scripts.flatMap((s) => s.records).filter((r) => r.selfRun).length;
      const started = state.blocks.filter((b) => b.status !== 'future').length;
      expect(getResult(state).selfRunRate).toBeCloseTo(marks / started);
      overnight += scripts.flatMap((s) => s.helps).filter((h) => h.leaveAt === null).length;
    }
    expect(overnight).toBeGreaterThan(10);
  });
});

describe('再生の時計', () => {
  const secondsToEnd = (slow: DayScript['slow'], frame: number, speed: 1 | 2) => {
    let time = 0;
    let frames = 0;
    while (time < DAY_END) {
      time = advance(slow, time, frame, speed);
      frames++;
    }
    return frames * frame;
  };
  const slow = [{ from: 2.3, to: 2.5, seconds: HELP_SECONDS }];

  test('等速は1日24秒、2倍速は12秒', () => {
    expect(secondsToEnd([], 1 / 60, 1)).toBeCloseTo(24, 1);
    expect(secondsToEnd([], 1 / 60, 2)).toBeCloseTo(12, 1);
  });

  test('助けに行くところだけ、速さによらず1.5秒かける', () => {
    expect(advance(slow, 2.3, HELP_SECONDS, 1)).toBeCloseTo(2.5);
    expect(advance(slow, 2.3, HELP_SECONDS, 2)).toBeCloseTo(2.5);
    expect(secondsToEnd(slow, 1 / 60, 1)).toBeCloseTo(24 - 0.6 + 1.5, 1);
  });

  test('ふりかえりで考えたことは、速さによらず読めるだけの時間をかける', () => {
    const talk = [{ from: 7.14, to: 7.58, seconds: RETRO_SECONDS }];
    for (const speed of [1, 2] as const) {
      expect(advance(talk, 7.14, RETRO_SECONDS - 0.1, speed)).toBeLessThan(7.58);
      expect(advance(talk, 7.14, RETRO_SECONDS, speed)).toBeCloseTo(7.58);
    }
  });

  test('コマの細かさが違っても、同じ秒数で同じ時刻に着く', () => {
    const run = (frame: number) => {
      let time = 0;
      for (let i = 0; i < 10 / frame; i++) time = advance(slow, time, frame, 1);
      return time;
    };
    expect(run(0.01)).toBeCloseTo(run(0.1), 6);
    expect(run(0.5)).toBeCloseTo(run(0.1), 6);
  });
});
