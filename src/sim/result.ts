// 評価。SPEC.md 6章

import { BALANCE, MEMBERS } from './balance';
import type { GameResult, GameState } from './types';

function rankOf(result: Omit<GameResult, 'rank'>): GameResult['rank'] {
  const { cardsDone, onTime, selfRunRate, operatedDays } = result;
  const letTeamRun = operatedDays.every((day) => day <= BALANCE.daysPerWeek);
  if (onTime && letTeamRun) return 'S';
  if (onTime && selfRunRate >= BALANCE.rank.selfRunForA) return 'A';
  if (onTime) return 'B';
  return cardsDone >= BALANCE.rank.cardsForC ? 'C' : 'D';
}

export function getResult(state: GameState): GameResult {
  const cardsDone = MEMBERS.reduce((sum, m) => sum + state.members[m].cardsDone, 0);
  const operatedDays = state.history
    .filter((log) => log.action.type !== 'none' || log.check)
    .map((log) => log.day);
  const started = state.blocks.filter((b) => b.status !== 'future');
  const selfRun = started.filter(
    (b) => b.solvedBy === 'help' && !operatedDays.includes(b.solvedAt!.day),
  );
  const result = {
    cardsDone,
    onTime: cardsDone === MEMBERS.length * BALANCE.cardsPerMember,
    selfRunRate: started.length === 0 ? 0 : selfRun.length / started.length,
    operatedDays,
  };
  return { ...result, rank: rankOf(result) };
}
