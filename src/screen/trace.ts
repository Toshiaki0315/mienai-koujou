// 困りごと1件が、誰にどう届いて、助け合いにつながったか（SPEC.md 7.6）。
// 記録に残っている出来事だけを、起きた順に並べる。答え合わせで初めて見せる

import { isAway } from '../sim';
import { BALANCE } from '../sim/balance';
import type { Block, GameState, HeardFrom, Moment, SimEvent, SpotId } from '../sim/types';
import { san, SPOT_NAME } from './words';

/** 経緯の1段。hours は、前の段からたった時間 */
export type Step = { at: Moment; hours: number } & What;

type What =
  | { type: 'stopped' }
  | { type: 'noticed' }
  | { type: 'wrote'; spot: SpotId }
  | { type: 'told'; by: 'standup' | 'evening' | 'chat' }
  /** 鳴らした場所ごとに並べる。聞こえる範囲が違うので */
  | { type: 'rang'; spot: SpotId }
  /** 会では、別のボードに書いたことだけが伝わった */
  | { type: 'elsewhere' }
  /** 解ける人が知った */
  | { type: 'heard'; from: HeardFrom }
  /** isAgain は、出張で途切れたあとか */
  | { type: 'went'; isApart: boolean; isAgain: boolean }
  | { type: 'cut_off' }
  | { type: 'solved'; by: 'help' | 'alone' };

/** 詰まりは時間の終わりに起きるので、止まって過ごすのは次の時間から */
export const hourAfter = ({ day, tick }: Moment): Moment =>
  tick + 1 < BALANCE.ticksPerDay ? { day, tick: tick + 1 } : { day: day + 1, tick: 0 };

const hourOf = ({ day, tick }: Moment) => day * BALANCE.ticksPerDay + tick;

/** その出来事が、経緯のどの段になるか。並べないものは null */
function stepOf(
  event: SimEvent,
  { id, needs }: Block,
  isApart: boolean,
  isAgain: boolean,
): What | null {
  if (!('blockId' in event) || event.blockId !== id) return null;
  switch (event.type) {
    case 'noticed':
      return { type: 'noticed' };
    case 'card_updated':
      return { type: 'wrote', spot: event.spot };
    case 'said_at_standup':
      return { type: 'told', by: 'standup' };
    case 'said_at_evening':
      return { type: 'told', by: 'evening' };
    case 'andon_rung':
      return { type: 'rang', spot: event.spot };
    case 'chat_posted':
      return { type: 'told', by: 'chat' };
    case 'said_elsewhere':
      return { type: 'elsewhere' };
    case 'learned':
      return event.member === needs ? { type: 'heard', from: event } : null;
    case 'help_started':
      return { type: 'went', isApart, isAgain };
    case 'help_cut_off':
      return { type: 'cut_off' };
    case 'solved':
      return { type: 'solved', by: event.by };
    default:
      return null;
  }
}

/** 伝えようとした段。同じ場で何度伝えても、はじめの1回だけを並べる */
const isTelling = ({ type }: What) =>
  type === 'wrote' || type === 'told' || type === 'rang' || type === 'elsewhere';

/** 止まってから untilDay の夕方までの経緯 */
export function traceOf(state: GameState, block: Block, untilDay: number): Step[] {
  const { history, factory } = state;
  const start = hourAfter(block.startedAt!);
  const found: { at: Moment; what: What }[] = [{ at: start, what: { type: 'stopped' } }];
  const told = new Set<string>();
  let hasHeard = false;
  for (const { day, ticks } of history.filter((log) => log.day <= untilDay))
    ticks.forEach(({ events }, tick) => {
      const isApart = [block.owner, block.needs].some((m) => isAway({ day, factory }, m));
      for (const event of events) {
        const isAgain = found.some((f) => f.what.type === 'cut_off');
        const what = stepOf(event, block, isApart, isAgain);
        if (!what) continue;
        if (isTelling(what)) {
          // 届いたあとの書き直しや言い直しは、並べない
          const key = JSON.stringify(what);
          if (hasHeard || told.has(key)) continue;
          told.add(key);
        }
        hasHeard ||= what.type === 'heard';
        // 進み具合表があると、止まったその場で気づく
        const at = hourOf({ day, tick }) < hourOf(start) ? start : { day, tick };
        found.push({ at, what });
      }
    });
  return found.map(({ at, what }, i) => ({
    ...what,
    at,
    hours: i ? hourOf(at) - hourOf(found[i - 1]!.at) : 0,
  }));
}

/** 解ける人に届いたか */
export const hasReached = (steps: readonly Step[]) => steps.some((s) => s.type === 'heard');

const TOLD = {
  standup: '朝会で、話に出た',
  evening: '夕会で、話に出た',
  chat: 'チャットに書き込まれた',
} as const;

const HEARD = {
  standup: '朝会で聞いた',
  evening: '夕会で聞いた',
  chat: 'チャットで読んだ',
} as const;

function heardWords(from: HeardFrom): string {
  if (from.by === 'kanban') return `${SPOT_NAME[from.spot]}のかんばんで見た`;
  return from.by === 'andon' ? `${SPOT_NAME[from.spot]}のあんどんで気づいた` : HEARD[from.by];
}

export function stepText(step: Step, { owner, needs }: Pick<Block, 'owner' | 'needs'>): string {
  switch (step.type) {
    case 'stopped':
      return `${san(owner)}の作業が止まった`;
    case 'noticed':
      return `${san(owner)}が、困りごとに気づいた`;
    case 'wrote':
      return `${SPOT_NAME[step.spot]}のかんばんに書かれた`;
    case 'told':
      return TOLD[step.by];
    case 'rang':
      return `${SPOT_NAME[step.spot]}のあんどんが鳴った`;
    case 'elsewhere':
      return '会では、「別のボードに書きました」とだけ伝わった';
    case 'heard': {
      const { from } = step;
      return `解き方を知る${san(needs)}が、${heardWords(from)}`;
    }
    case 'went':
      if (step.isApart) return `離れたまま、${step.isAgain ? 'また' : ''}相談が始まった`;
      return `${san(needs)}が、${step.isAgain ? 'もう一度、' : ''}助けに行った`;
    case 'cut_off':
      return '出張で離れ、助け合いがいったん止まった';
    case 'solved':
      return step.by === 'help' ? '助け合いで解けた' : `${san(owner)}が、自力で解いた`;
  }
}
