// 評価。SPEC.md 6章

import { BALANCE, MEMBERS, TOTAL_CARDS } from './balance';
import type { GameResult, GameState } from './types';

function rankOf(result: Omit<GameResult, 'rank'>, hadIncident: boolean): GameResult['rank'] {
  const { cardsDone, onTime, selfRunRate, operatedDays } = result;
  const touched = operatedDays.filter((day) => day > BALANCE.daysPerWeek).length;
  const letTeamRun = touched <= (hadIncident ? BALANCE.incident.responseDays : 0);
  if (onTime && letTeamRun) return 'S';
  if (onTime && selfRunRate >= BALANCE.rank.selfRunForA) return 'A';
  if (onTime) return 'B';
  return cardsDone >= BALANCE.rank.cardsForC ? 'C' : 'D';
}

export function getResult(state: GameState): GameResult {
  const cardsDone = MEMBERS.reduce((sum, m) => sum + state.members[m].cardsDone, 0);
  const operatedDays = state.history
    .filter((log) => log.actions.length > 0 || log.check)
    .map((log) => log.day);
  const started = state.blocks.filter((b) => b.status !== 'future');
  const selfRun = started.filter(
    (b) => b.solvedBy === 'help' && !operatedDays.includes(b.solvedAt!.day),
  );
  const result = {
    cardsDone,
    onTime: cardsDone === TOTAL_CARDS,
    selfRunRate: started.length === 0 ? 0 : selfRun.length / started.length,
    operatedDays,
  };
  return { ...result, rank: rankOf(result, state.factory.incident !== null) };
}
