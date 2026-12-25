// 金曜の夕方の「見立て」（SPEC.md 7.5）。答え合わせの前に、1人と、その手がかりを選んでもらう。
// 当たりかどうかは、答え合わせで初めて見せる

import { MEMBERS } from '../sim/balance';
import { CLUE_LABEL, CLUES, NO_GUESS, type ClueChoice, type Guess } from './clues';
import { setWho } from './colors';
import { button, el } from './dom';
import { MEMBER_NAME, san } from './words';

/** 1つだけ選べるボタンの並び。もう一度押すと、選ぶ前に戻る */
function choiceGroup<T extends string>(
  className: string,
  labelledBy: string,
  options: readonly T[],
  labelOf: (option: T) => string,
  onChange: (chosen: T | null) => void,
) {
  const node = el('div', className);
  node.setAttribute('role', 'group');
  node.setAttribute('aria-labelledby', labelledBy);
  let chosen: T | null = null;
  const buttons = options.map((option) => {
    const item = button(labelOf(option), () => {
      chosen = chosen === option ? null : option;
      options.forEach((o, i) => buttons[i]!.setAttribute('aria-pressed', String(o === chosen)));
      onChange(chosen);
    });
    item.setAttribute('aria-pressed', 'false');
    return item;
  });
  node.append(...buttons);
  return { node, buttons };
}

export function guessPanel(onGuess: (guess: Guess) => void): HTMLElement {
  let guess = NO_GUESS;
  const change = (part: Partial<Guess>) => {
    guess = { ...guess, ...part };
    onGuess(guess);
  };
  const question = el('p', '', '今週、いちばん長く見えていなかったのは、誰の困りごとでしょう？');
  question.id = 'guess-question';
  const people = choiceGroup('choices', question.id, MEMBERS, (m) => MEMBER_NAME[m], (member) =>
    change({ member }),
  );
  MEMBERS.forEach((m, i) => {
    people.buttons[i]!.setAttribute('aria-label', `${san(m)}の困りごと`);
    setWho(people.buttons[i]!, m);
  });

  const why = el('p', '', 'いちばんの手がかりは、何でしたか？');
  why.id = 'guess-why';
  const choices: readonly ClueChoice[] = [...CLUES, 'unsure'];
  const clues = choiceGroup('choices clues', why.id, choices, (c) => CLUE_LABEL[c], (clue) =>
    change({ clue }),
  );

  const node = el('section', 'guess');
  const head = el('div', 'guess-head');
  head.append(el('h2', '', '見立て'), question);
  node.append(
    head,
    people.node,
    why,
    clues.node,
    el('p', 'hint', '足あと、札の更新時刻、今週の顔が手がかりです。どちらも、選ばずに進んでかまいません'),
  );
  return node;
}
