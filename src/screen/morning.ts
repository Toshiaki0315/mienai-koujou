// 朝に選べる操作（SPEC.md 7.3）。できない操作は、はじめから並べない。

import type { MorningAction, SpotId, ToolId } from '../sim/types';
import type { PublicTools } from './public-day';

export type Verb = 'place' | 'move' | 'remove';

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
  move: '動かす',
  remove: '外す',
};

export function verbsFor(tools: PublicTools, tool: ToolId): Verb[] {
  if (!tools[tool]) return ['place'];
  // 朝会には場所がないので、動かせない
  return tool === 'standup' ? ['remove'] : ['move', 'remove'];
}

/** 置く先に選べる場所。今ある場所へ動かしても手間がかかるだけなので、選べないようにする */
export const spotsFor = (tools: PublicTools, tool: 'kanban' | 'andon'): SpotId[] =>
  ALL_SPOTS.filter((spot) => spot !== tools[tool]);

/** 場所を選ばなくても決まる操作。場所が要るなら null */
export function actionWithoutSpot(tool: ToolId, verb: Verb): MorningAction | null {
  if (verb === 'remove') return { type: 'remove', tool };
  return tool === 'standup' ? { type: 'place', tool } : null;
}
