// 朝に選べる操作（SPEC.md 7.3）。できない操作は、はじめから並べない。

import type { HabitTool, MorningAction, SpotId, SpotTool, ToolId } from '../sim/types';
import type { PublicTools } from './public-day';

export type Verb = 'place' | 'add' | 'move' | 'remove';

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
};

export const isSpotTool = (tool: ToolId): tool is SpotTool => tool === 'kanban' || tool === 'andon';

export const isSamePick = (a: Pick | null, b: Pick) =>
  a?.tool === b.tool && a.verb === b.verb && a.from === b.from;

/** その場について、今朝できること */
export function picksFor(tools: PublicTools, tool: ToolId): Pick[] {
  if (!isSpotTool(tool)) return [{ tool, verb: tools[tool] ? 'remove' : 'place' }];
  const spots = tools[tool];
  if (!spots.length) return [{ tool, verb: 'place' }];
  return [
    ...spots.flatMap((from): Pick[] => [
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
  if (verb === 'remove') return { type: 'remove', tool, ...(from ? { from } : {}) };
  return isSpotTool(tool) ? null : { type: 'place', tool: tool satisfies HabitTool };
}

/** 場所を選んで決まる操作 */
export function actionAt({ tool, verb, from }: Pick, spot: SpotId): MorningAction {
  if (!isSpotTool(tool) || verb === 'remove') throw new Error('場所を選ばない操作です');
  return verb === 'move'
    ? { type: 'move', tool, spot, ...(from ? { from } : {}) }
    : { type: verb, tool, spot };
}
