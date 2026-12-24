// 朝の操作。SPEC.md 4.3

import { BALANCE, forEachMember, MEMBERS } from './balance';
import type {
  DayLog,
  GameState,
  MemberId,
  MorningAction,
  OverheadKind,
  SpotId,
  SpotTool,
  ToolId,
} from './types';

/** その人の借りに積み、場に使った時間としても残す */
export function loseTime(
  state: GameState,
  overhead: DayLog['overhead'],
  kind: OverheadKind,
  hours: number,
  members: readonly MemberId[] = MEMBERS,
): void {
  for (const m of members) state.members[m].debt += hours;
  overhead[kind] += hours * members.length;
}

/** 今のボードの前で起きたことは、ボードの場所が変わったり、なくなったりしたら忘れる */
function forgetBoardVisits(state: GameState): void {
  for (const block of state.blocks) {
    block.overlooked = false;
    block.notUpdated = false;
    if (block.overload === 'confused') block.overload = null;
  }
}

/** 知らせの場をなくしたら、そこで埋もれたことも忘れる */
function forgetIgnored(state: GameState): void {
  for (const block of state.blocks) if (block.overload === 'ignored') block.overload = null;
}

const isSpotTool = (tool: ToolId): tool is SpotTool => tool === 'kanban' || tool === 'andon';

/** 動かすか外す場が、置いた順の何番目か。1つだけなら from はなくてもよい */
function whichOne(placed: readonly { spot: SpotId }[], tool: SpotTool, from?: SpotId): number {
  if (!placed.length) throw new Error(`まだ置いていません: ${tool}`);
  if (from === undefined && placed.length > 1)
    throw new Error(`2つ以上あるので、どれのことかを示してください: ${tool}`);
  const index = from === undefined ? 0 : placed.findIndex((p) => p.spot === from);
  if (index < 0) throw new Error(`そこにはありません: ${tool} ${from}`);
  return index;
}

/** 場所に置く場の操作 */
type SpotAction =
  | Extract<MorningAction, { tool: SpotTool; spot: SpotId }>
  | { type: 'remove'; tool: SpotTool; from?: SpotId };

function applyToSpot(
  state: GameState,
  overhead: DayLog['overhead'],
  action: SpotAction,
): void {
  const { tools } = state;
  const { tool } = action;
  const placed: { spot: SpotId }[] = tools[tool];
  const refuseTaken = (others: readonly { spot: SpotId }[], spot: SpotId) => {
    if (others.some((p) => p.spot === spot))
      throw new Error(`同じ場所には置けません: ${tool} ${spot}`);
  };

  if (action.type === 'place' || action.type === 'add') {
    if (action.type === 'place' && placed.length) throw new Error(`すでに置いてあります: ${tool}`);
    if (action.type === 'add' && !placed.length) throw new Error(`まだ置いていません: ${tool}`);
    refuseTaken(placed, action.spot);
    if (tool === 'andon') tools.andon.push({ spot: action.spot });
    else
      tools.kanban.push({
        spot: action.spot,
        freshness: BALANCE.kanban.freshStart,
        cards: forEachMember(() => null),
      });
    return;
  }

  const index = whichOne(placed, tool, action.from);
  if (action.type === 'remove') {
    placed.splice(index, 1);
    if (tool === 'andon') forgetIgnored(state);
  } else {
    refuseTaken(placed.filter((_, i) => i !== index), action.spot);
    placed[index]!.spot = action.spot;
    if (tool === 'kanban') tools.kanban[index]!.freshness = BALANCE.kanban.freshAfterMove;
    loseTime(state, overhead, 'move', BALANCE.moveHours);
  }
  if (tool === 'kanban') forgetBoardVisits(state);
}

/** 朝の操作を、した順に state に反映する。できない操作か、多すぎるなら例外 */
export function applyActions(
  state: GameState,
  overhead: DayLog['overhead'],
  actions: readonly MorningAction[],
): void {
  if (actions.length > state.morningLimit)
    throw new Error(`今朝できる操作は${state.morningLimit}つまでです`);
  for (const action of actions) applyAction(state, overhead, action);
}

function applyAction(
  state: GameState,
  overhead: DayLog['overhead'],
  action: MorningAction,
): void {
  if (action.type === 'none') return;
  if (isSpotTool(action.tool)) {
    applyToSpot(state, overhead, action as SpotAction);
    return;
  }

  const { tools } = state;
  if (action.type === 'hold') {
    if (tools.retro) throw new Error('ふりかえりは、1日に1回までです');
    tools.retro = true;
    return;
  }
  const { tool } = action;
  const starts = action.type === 'place';
  if (Boolean(tools[tool]) === starts)
    throw new Error(starts ? `すでに置いてあります: ${tool}` : `まだ置いていません: ${tool}`);
  if (tool === 'chat') {
    tools.chat = starts ? { attention: BALANCE.chat.attentionStart } : null;
    if (!starts) forgetIgnored(state);
  } else {
    tools[tool] = starts;
  }
}
