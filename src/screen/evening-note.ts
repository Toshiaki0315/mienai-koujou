// 夕方のひとこと（SPEC.md 7.5）。昼の画面に出た助け合いだけを数える

import { DEPT, MEMBERS } from '../sim/balance';
import { solvedIn, type HelpPair, type PublicDay } from './public-day';
import { DEPT_NAME } from './words';

export interface EveningNote {
  /** その日に、助け合いで解けた件数 */
  count: number;
  text: string;
}

/** 助け合った2つの部署。向きは問わない */
const deptsOf = ({ helper, owner }: HelpPair) => [DEPT[helper], DEPT[owner]].sort().join('-');

export function eveningNote({ term, hours, solvedBefore, operated }: PublicDay): EveningNote {
  const today = solvedIn(hours);
  const count = today.length;
  const before = solvedBefore.flatMap((d) => d.pairs);
  // 続けて遊んでいるときは、その期のことだと断る。前の期にも、助け合いはあったはずだから
  const isFirstTerm = term === 1;
  const within = isFirstTerm ? '' : 'この期で';
  const soFar = isFirstTerm ? 'これまでに' : 'この期に';
  return { count, text: noteText() };

  function noteText(): string {
    if (!count)
      return before.length ? `${soFar}、合わせて${before.length}件が助け合いで解けています` : '';
    if (!before.length) return `${within || 'このチームで'}初めて、助け合いで困りごとが解けました`;

    const isFirstAlone = !operated && !solvedBefore.some((d) => !d.operated && d.pairs.length);
    if (isFirstAlone) return `${within}初めて、あなたが何も変えなかった日に、チームだけで解きました`;

    const helpers = new Set(before.map((p) => p.helper));
    const allHelpers = new Set([...helpers, ...today.map((p) => p.helper)]);
    if (helpers.size < MEMBERS.length && allHelpers.size === MEMBERS.length)
      return `これで${MEMBERS.length}人全員が、${isFirstTerm ? '' : 'この期に'}誰かを助けたことになります`;

    const known = new Set(before.map(deptsOf));
    const first = today.find((p) => !known.has(deptsOf(p)));
    if (first)
      return `${DEPT_NAME[DEPT[first.helper]]}と${DEPT_NAME[DEPT[first.owner]]}が、${within}初めて助け合いました`;

    if (count > Math.max(...solvedBefore.map((d) => d.pairs.length)))
      return `${within || 'これまでで'}、いちばん多く解けた日です`;
    return `${soFar}、合わせて${before.length + count}件が助け合いで解けています`;
  }
}
