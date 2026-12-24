// 時間を比べる横棒。答え合わせと結果で使う

import { el } from './dom';
import { hoursLabel } from './review-words';

export interface BarRow {
  label: string;
  hours: number;
  /** 先週の時間。比べるものがなければ null */
  before: number | null;
}

/** max は、並べて比べる棒どうしで同じ値にする。棒の長さが同じなら、同じ時間になる */
export function barList(rows: readonly BarRow[], max: number): HTMLElement {
  const list = el('ul', 'bars');
  for (const { label, hours, before } of rows) {
    const item = el('li');
    const bars = el('div', 'bar-pair');
    bars.append(bar(hours, max, before === null ? '' : '今週'));
    if (before !== null) bars.append(bar(before, max, '先週'));
    item.append(el('span', 'bar-label', label), bars);
    list.append(item);
  }
  return list;
}

function bar(hours: number, max: number, week: '' | '今週' | '先週'): HTMLElement {
  const node = el('div', week === '先週' ? 'hours before' : 'hours');
  node.style.setProperty('--length', String(max > 0 ? hours / max : 0));
  if (week) node.append(el('span', 'unseen-label', week));
  node.append(el('i'), el('span', 'value', hoursLabel(hours)));
  return node;
}
