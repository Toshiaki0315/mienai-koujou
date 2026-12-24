// 近くで確かめるときの、確認と報告（SPEC.md 7.4）

import type { CheckReport, MemberId } from '../sim/types';
import { button, el } from './dom';
import { MEMBER_COLOR } from './floor';
import { MEMBER_NAME, san } from './words';

export interface CheckResult {
  lines: readonly string[];
  face: CheckReport['trustLevel'];
}

/**
 * 確かめるかを聞き、確かめたら報告を見せる。閉じたら onClose を呼ぶ。
 * 確かめるまでは、相手について何も見せない
 */
export function openCheckDialog(
  parent: HTMLElement,
  member: MemberId,
  check: () => CheckResult,
  onClose: () => void,
): void {
  const dialog = el('dialog', 'check');
  const title = el('h2', '', `${san(member)}を近くで確かめますか？`);
  title.id = 'check-title';
  dialog.setAttribute('aria-labelledby', title.id);

  const buttons = el('div', 'buttons');
  const close = () => dialog.close();
  const confirm = button('確かめる', () => {
    const { lines, face } = check();
    const words = el('div', 'words');
    words.append(...lines.map((line) => el('p', '', line)));
    const report = el('div', 'report');
    report.append(portrait(member, face), words);
    title.textContent = `${san(member)}の様子`;
    const done = button('昼に戻る', close);
    done.className = 'primary';
    buttons.replaceChildren(done);
    dialog.replaceChildren(title, report, buttons);
    done.focus();
  });
  confirm.className = 'primary';
  buttons.append(confirm, button('やめておく', close));
  dialog.append(
    title,
    el('p', '', `${san(member)}には、少し手を止めてもらいます。確かめられるのは、1日に1人だけです。`),
    buttons,
  );
  dialog.addEventListener('close', () => {
    dialog.remove();
    onClose();
  });
  parent.append(dialog);
  dialog.showModal();
}

/** 目と口の形。表情は3段階で、この画面でだけ見せる。低いときも、怒った顔ではなく緊張した顔にする */
const FACES: Readonly<Record<CheckReport['trustLevel'], { eyes: string; mouth: string }>> = {
  high: { eyes: 'M34 46q5 -7 10 0M56 46q5 -7 10 0', mouth: 'M36 60q14 15 28 0' },
  mid: { eyes: 'M39 43v5M61 43v5', mouth: 'M40 63h20' },
  low: { eyes: 'M35 49q4 4 9 1M56 50q5 3 9 -1M33 40l10 -4M67 40l-10 -4', mouth: 'M42 65q4 -3 8 0t8 0' },
};

function portrait(member: MemberId, face: CheckReport['trustLevel']): HTMLElement {
  const { eyes, mouth } = FACES[face];
  const node = el('div', 'portrait');
  node.innerHTML = `
    <svg viewBox="0 0 100 120" aria-hidden="true" stroke-linecap="round" stroke-width="4" fill="none">
      <rect x="18" y="78" width="64" height="60" rx="20" fill="${MEMBER_COLOR[member]}" />
      <circle cx="50" cy="50" r="33" fill="#fffdf6" stroke="#22302f" />
      <path d="${eyes}" stroke="#22302f" />
      <path d="${mouth}" stroke="#22302f" />
    </svg>`;
  node.append(el('b', '', MEMBER_NAME[member]));
  return node;
}
