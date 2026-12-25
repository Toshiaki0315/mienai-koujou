// その週のニコニコカレンダー（SPEC.md 7.3、7.5）。月曜の朝は先週の分を、金曜の夕方は、その日までの分を見せる。
// 並べるのは、各自が夕方に貼った顔。どうしてその顔なのかは、ここでは説明しない

import { BALANCE, DEPT, MEMBERS } from '../sim/balance';
import type { DeptId, MemberId, Mood } from '../sim/types';
import { setWho } from './colors';
import { el } from './dom';
import type { PublicMoods } from './public-day';
import { DEPT_NAME, MEMBER_NAME, MOOD_NAME, weekdayOf, weekOf } from './words';

const DEPTS: readonly DeptId[] = [...new Set(MEMBERS.map((m) => DEPT[m]))];

/** 目と口の形。色だけに頼らず、口の形でも見分けられるようにする */
const FACES: Readonly<Record<Mood, { eyes: string; mouth: string }>> = {
  good: { eyes: 'M7 9.5q1.5 -2 3 0M14 9.5q1.5 -2 3 0', mouth: 'M7 14q5 5 10 0' },
  fair: { eyes: 'M8.5 8.5v1.5M15.5 8.5v1.5', mouth: 'M8 15.5h8' },
  bad: { eyes: 'M7 9q1.5 2 3 0M14 9q1.5 2 3 0', mouth: 'M7.5 17q4.5 -4 9 0' },
};

function faceIcon(mood: Mood): HTMLElement {
  const node = el('span', `face ${mood}`);
  const { eyes, mouth } = FACES[mood];
  node.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" /><path d="${eyes}" /><path d="${mouth}" /></svg>`;
  return node;
}

function legend(): HTMLElement {
  const list = el('ul', 'mood-legend');
  for (const mood of ['good', 'fair', 'bad'] as const) {
    const item = el('li');
    item.append(faceIcon(mood), MOOD_NAME[mood]);
    list.append(item);
  }
  return list;
}

/** 1つの部署の、1週間ぶんの表。今日からあとは、まだ空けておく */
function deptTable(dept: DeptId, moods: PublicMoods, day: number): HTMLElement {
  const table = el('table');
  const first = (moods.week - 1) * BALANCE.daysPerWeek + 1;
  const days = Array.from({ length: BALANCE.daysPerWeek }, (_, i) => first + i);

  const head = el('tr');
  const corner = el('th', 'dept', DEPT_NAME[dept]);
  corner.scope = 'col';
  head.append(
    corner,
    ...days.map((d) => {
      const cell = el('th', '', weekdayOf(d));
      cell.scope = 'col';
      if (d === day) cell.setAttribute('aria-current', 'date');
      return cell;
    }),
  );

  const row = (member: MemberId) => {
    const node = el('tr');
    const name = el('th', 'name', MEMBER_NAME[member]);
    name.scope = 'row';
    setWho(name, member);
    const cells = days.map((d) => {
      const mood = moods.days.find((m) => m.day === d)?.faces[member];
      const cell = el('td');
      if (mood) cell.append(faceIcon(mood), el('span', 'spoken-only', MOOD_NAME[mood]));
      else if (mood === null) cell.append(el('span', 'trip', '出張'));
      else cell.append(el('span', 'face empty'), el('span', 'spoken-only', 'まだ'));
      return cell;
    });
    node.append(name, ...cells);
    return node;
  };
  const [thead, tbody] = [el('thead'), el('tbody')];
  thead.append(head);
  tbody.append(...MEMBERS.filter((m) => DEPT[m] === dept).map(row));
  table.append(thead, tbody);
  return table;
}

/** day は今日。その曜日に印を付ける */
export function moodCalendar(moods: PublicMoods, day: number): HTMLElement {
  const node = el('section', 'moods');
  const head = el('div', 'moods-head');
  head.append(
    el('h2', '', `${moods.week !== weekOf(day) ? '先週の' : ''}ニコニコカレンダー`),
    el('p', '', '1日の終わりに、各自がその日の調子を貼ります'),
    legend(),
  );
  const tables = el('div', 'moods-tables');
  tables.append(...DEPTS.map((dept) => deptTable(dept, moods, day)));
  node.append(head, tables);
  return node;
}
