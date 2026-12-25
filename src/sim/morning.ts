// 朝の操作。SPEC.md 4.3

import { BALANCE, forEachMember, isFriday, isSpotTool } from './balance';
import { loseTime, type Ledger } from './overhead';
import type { GameState, MorningAction, SpotId, SpotTool } from './types';

/** 今のボードの前で起きたことは、ボードの場所が変わったり、なくなったりしたら忘れる */
function forgetBoardVisits(state: GameState): void {
  for (const block of state.blocks) {
    block.overlooked = false;
    block.notUpdated = false;
    if (block.overload === 'confused' || block.overload === 'elsewhere') block.overload = null;
  }
}

/** 知らせの場をなくしたら、そこで埋もれたことも忘れる */
function forgetIgnored(state: GameState): void {
  for (const block of state.blocks) if (block.overload === 'ignored') block.overload = null;
}

/** あんどんを動かすか外したら、そこでついていた灯りは消える。届かなかったことも忘れる */
function putOutLamps(state: GameState, spot: SpotId): void {
  for (const block of state.blocks) {
    block.lamps = block.lamps.filter((s) => s !== spot);
    if (block.overload === 'unheard' && !block.lamps.length) block.overload = null;
  }
}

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

function applyToSpot(ledger: Ledger, action: SpotAction): void {
  const { state } = ledger;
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
        placedOn: state.day,
        freshness: BALANCE.kanban.freshStart,
        cards: forEachMember(() => null),
      });
    return;
  }

  const index = whichOne(placed, tool, action.from);
  if (tool === 'andon') putOutLamps(state, placed[index]!.spot);
  if (action.type === 'remove') {
    placed.splice(index, 1);
    if (tool === 'andon') forgetIgnored(state);
  } else {
    refuseTaken(placed.filter((_, i) => i !== index), action.spot);
    placed[index]!.spot = action.spot;
    if (tool === 'kanban') {
      tools.kanban[index]!.freshness = BALANCE.kanban.freshAfterMove;
      tools.kanban[index]!.placedOn = state.day;
    }
    loseTime(ledger, 'move', BALANCE.moveHours);
  }
  if (tool === 'kanban') forgetBoardVisits(state);
}

/** 朝の操作を、した順に state に反映する。できない操作か、多すぎるなら例外 */
export function applyActions(ledger: Ledger, actions: readonly MorningAction[]): void {
  const { morningLimit } = ledger.state;
  if (actions.length > morningLimit)
    throw new Error(`今朝できる操作は${morningLimit}つまでです`);
  for (const action of actions) applyAction(ledger, action);
}

function applyAction(ledger: Ledger, action: MorningAction): void {
  if (action.type === 'none') return;
  if (isSpotTool(action.tool)) {
    applyToSpot(ledger, action as SpotAction);
    return;
  }

  const { state } = ledger;
  const { tools } = state;
  if (action.type === 'hold') {
    if (!isFriday(state.day)) throw new Error('ふりかえりを開けるのは、金曜だけです');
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
