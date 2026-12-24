// 信頼と正直さ。SPEC.md 4.2

import { BALANCE } from './balance';
import type { MemberState, TrustLevel } from './types';

export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export function trustLevelOf(trust: number): TrustLevel {
  if (trust >= BALANCE.trust.high) return 'high';
  return trust >= BALANCE.trust.mid ? 'mid' : 'low';
}

/** 詰まりを隠さず出す確率 */
export const honestyOf = (trust: number) => BALANCE.honesty[trustLevelOf(trust)];

export function addTrust(member: MemberState, amount: number): void {
  member.trust = clamp(member.trust + amount, BALANCE.trust.min, BALANCE.trust.max);
}
