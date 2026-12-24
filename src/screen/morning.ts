// 朝に選べる操作（SPEC.md 7.3）。できない操作は、はじめから並べない。

import type { HabitTool, MorningAction, SpotId, SpotTool, ToolId } from '../sim/types';
import { toolsAfter, type PublicTools } from './public-day';

export type Verb = 'place' | 'add' | 'move' | 'remove' | 'hold';

/** 押したボタン。from は、動かすか外す場が今ある場所 */
export interface Pick {
  tool: ToolId;
  verb: Verb;
  from?: SpotId;
}

export const ALL_SPOTS: readonly SpotId[] = [
  'meeting',
  'lab',
  'entrance',
  'corridor',
  'tea',
  'line',
  'itdesk',
];

export const VERB_LABEL: Readonly<Record<Verb, string>> = {
  place: '置く',
  add: 'もう1つ置く',
  move: '動かす',
  remove: '外す',
  hold: '今日開く',
};

export const isSpotTool = (tool: ToolId): tool is SpotTool => tool === 'kanban' || tool === 'andon';

export const isSamePick = (a: Pick | null, b: Pick) =>
  a?.tool === b.tool && a.verb === b.verb && a.from === b.from;

/**
 * その場について、今朝できること。tools は、今朝ここまでに選んだ操作（chosen）のあとの様子。
 * 今朝変えたばかりの場は、選んだ操作を取り消せばよいので、ここには出さない
 */
export function picksFor(
  tools: PublicTools,
  tool: ToolId,
  chosen: readonly MorningAction[] = [],
): Pick[] {
  const today = chosen.filter((a) => a.type !== 'none' && a.tool === tool);
  if (!isSpotTool(tool)) {
    if (today.length) return [];
    return [{ tool, verb: tool === 'retro' ? 'hold' : tools[tool] ? 'remove' : 'place' }];
  }
  const spots = tools[tool];
  if (!spots.length) return [{ tool, verb: 'place' }];
  return [
    ...spots
      .filter((spot) => !today.some((a) => 'spot' in a && a.spot === spot))
      .flatMap((from): Pick[] => [
        { tool, verb: 'move', from },
        { tool, verb: 'remove', from },
      ]),
    // 同じ場所には1つずつしか置けない
    ...(spots.length < ALL_SPOTS.length ? [{ tool, verb: 'add' } satisfies Pick] : []),
  ];
}

/** 置く先に選べる場所。同じ種類の場がもうある場所には置けない */
export const spotsFor = (tools: PublicTools, tool: SpotTool): SpotId[] =>
  ALL_SPOTS.filter((spot) => !tools[tool].includes(spot));

/** 場所をまだ選んでいない操作なら、置く場の種類。場所がいらなければ null */
export const needsSpot = ({ tool, verb }: Pick): SpotTool | null =>
  isSpotTool(tool) && verb !== 'remove' ? tool : null;

/** 場所を選ばなくても決まる操作。場所が要るなら null */
export function actionWithoutSpot({ tool, verb, from }: Pick): MorningAction | null {
  if (tool === 'retro') return { type: 'hold', tool };
  if (verb === 'remove') return { type: 'remove', tool, ...(from ? { from } : {}) };
  return isSpotTool(tool) ? null : { type: 'place', tool: tool satisfies HabitTool };
}

/** 場所を選んで決まる操作 */
export function actionAt({ tool, verb, from }: Pick, spot: SpotId): MorningAction {
  if (!isSpotTool(tool) || verb === 'remove' || verb === 'hold') throw new Error('場所を選ばない操作です');
  return verb === 'move'
    ? { type: 'move', tool, spot, ...(from ? { from } : {}) }
    : { type: verb, tool, spot };
}

/** 今ある場に対して、その操作ができるか */
function canDo(tools: PublicTools, action: MorningAction): boolean {
  if (action.type === 'none') return false;
  if (action.type === 'hold') return !tools.retro;
  const { tool } = action;
  if (!isSpotTool(tool)) return tools[tool] === (action.type === 'remove');
  const spots = tools[tool];
  const hasFrom = !('from' in action) || !action.from || spots.includes(action.from);
  const isFree = !('spot' in action) || !spots.includes(action.spot);
  const needsOne = action.type === 'move' || action.type === 'remove';
  return hasFrom && isFree && (!needsOne || spots.length > 0);
}

/** 1つめを置くのか、もう1つ足すのかを、今ある数に合わせる */
function asPlaceOrAdd(tools: PublicTools, action: MorningAction): MorningAction {
  if ((action.type !== 'place' && action.type !== 'add') || !('spot' in action)) return action;
  return { ...action, type: tools[action.tool].length ? 'add' : 'place' };
}

/**
 * 選んだ操作の1つを取り消す。残りは、選んだ順にやり直す。
 * 取り消した操作をあてにしていたものは、一緒に消えることがある
 */
export function withoutAction(
  tools: PublicTools,
  actions: readonly MorningAction[],
  index: number,
): MorningAction[] {
  const kept: MorningAction[] = [];
  let now = tools;
  for (const action of actions.toSpliced(index, 1)) {
    const next = asPlaceOrAdd(now, action);
    if (!canDo(now, next)) continue;
    kept.push(next);
    now = toolsAfter(now, next);
  }
  return kept;
}
