// 金曜の夕方の「見立て」（SPEC.md 7.5）。答え合わせの前に、1人選んでもらう。
// 当たりかどうかは、答え合わせで初めて見せる

import { MEMBERS } from '../sim/balance';
import type { MemberId } from '../sim/types';
import { setWho } from './colors';
import { button, el } from './dom';
import { MEMBER_NAME, san } from './words';

export function guessPanel(onGuess: (member: MemberId | null) => void): HTMLElement {
  const node = el('section', 'guess');
  const title = el('h2', '', '見立て');
  const question = el('p', '', '今週、いちばん長く見えていなかったのは、誰の困りごとでしょう？');
  question.id = 'guess-question';
  const choices = el('div', 'choices');
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-labelledby', question.id);
  let chosen: MemberId | null = null;
  const buttons = MEMBERS.map((member) => {
    const node = button(MEMBER_NAME[member], () => {
      // もう一度押すと、選ぶ前に戻る
      chosen = chosen === member ? null : member;
      MEMBERS.forEach((m, i) => buttons[i]!.setAttribute('aria-pressed', String(m === chosen)));
      onGuess(chosen);
    });
    node.setAttribute('aria-pressed', 'false');
    node.setAttribute('aria-label', `${san(member)}の困りごと`);
    setWho(node, member);
    return node;
  });
  choices.append(...buttons);
  const head = el('div', 'guess-head');
  head.append(title, question);
  node.append(
    head,
    choices,
    el('p', 'hint', '足あと、札の更新時刻、今週の顔が手がかりです。選ばずに進んでもかまいません'),
  );
  return node;
}
