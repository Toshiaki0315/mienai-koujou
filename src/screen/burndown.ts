// 残りの仕事のバーンダウンチャート（SPEC.md 7.6）。
// 上は、予定と本当の残り。下は、同じ時間の、見えていなかった困りごとの数。
// 見えないまま止まった時間に、線が横ばいになることを見比べられるようにする。
// 同じ工場をもう一度遊んだときは、前回の残りも重ねる

import { BALANCE, MEMBERS, TOTAL_CARDS } from '../sim/balance';
import { button, el, setText } from './dom';
import { PLAN_HOURS, planAt, type Burndown, type WeekReview } from './review';
import { lastTimeSentence, paceSentence, workLabel } from './review-words';
import { weekdayOf, weekName, weekOf } from './words';

const GAME_HOURS = BALANCE.days * BALANCE.ticksPerDay;
/** 目盛りの間隔（時間ぶん） */
const GRID_HOURS = 100;

const svg = (tag: string, attributes: Record<string, string | number>): SVGElement => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
};

/** 幅いっぱいに伸ばす図。線の太さは伸ばさない */
const plot = (className: string, height: number): SVGElement =>
  svg('svg', {
    class: className,
    viewBox: `0 0 ${GAME_HOURS} ${height}`,
    preserveAspectRatio: 'none',
    'aria-hidden': 'true',
  });

const pointsOf = (left: readonly number[], y: (hours: number) => number) =>
  left.map((v, hour) => `${hour},${y(v)}`).join(' ');

/** last は、前回同じ工場を遊んだときの、10日ぶんの残り。初めてなら null */
export function burndownChart(
  { term, burndown }: Pick<WeekReview, 'term' | 'burndown'>,
  last: Burndown | null,
): HTMLElement {
  const { total, left, hidden, cardsDone } = burndown;
  const root = el('section', 'burndown');
  root.append(el('h2', '', '残りの仕事'), el('p', '', paceSentence(burndown)));
  if (last) root.append(el('p', '', lastTimeSentence(burndown, last)));

  // 選んだ日の夕方の数字。選んでいなければ、いちばん新しい日
  const readout = el('ul', 'legend readout');
  readout.setAttribute('aria-live', 'polite');
  const entry = (className: string) => {
    const item = el('li');
    const text = el('span');
    item.append(el('i', className), text);
    readout.append(item);
    return text;
  };
  const when = el('b');
  const first = el('li');
  first.append(when);
  readout.append(first);
  const texts = {
    left: entry('left'),
    last: last && entry('last'),
    plan: entry('plan'),
    hidden: entry('unseen'),
  };
  const sayOn = (day: number) => {
    const hour = day * BALANCE.ticksPerDay;
    const start = hour - BALANCE.ticksPerDay;
    const unseenOn = (of: Burndown) => of.hidden.slice(start, hour).reduce((a, b) => a + b, 0);
    const leftOn = (of: Burndown) =>
      `${workLabel(of.left[hour]!)}（終わったカード ${of.cardsDone[day - 1]}/${TOTAL_CARDS}枚）`;
    return {
      when: `${weekName(term, weekOf(day))}の${weekdayOf(day)}曜の夕方`,
      left: `本当の残り ${leftOn(burndown)}`,
      ...(last && { last: `前回の残り ${leftOn(last)}` }),
      plan: `予定の残り ${workLabel(planAt(total, hour))}`,
      hidden: `この日の、見えなかった時間 ${unseenOn(burndown)}時間${last ? `（前回は${unseenOn(last)}時間）` : ''}`,
    };
  };
  const show = (day: number) => {
    const said = sayOn(day);
    setText(when, said.when);
    setText(texts.left, said.left);
    if (texts.last) setText(texts.last, said.last!);
    setText(texts.plan, said.plan);
    setText(texts.hidden, said.hidden);
  };

  const lines = plot('lines', total);
  const y = (hours: number) => total - hours;
  for (let at = 0; at < total; at += GRID_HOURS)
    lines.append(svg('line', { class: 'grid', x1: 0, x2: GAME_HOURS, y1: y(at), y2: y(at) }));
  // 前回と同じ進み方のところでも両方が見えるように、太く薄い線をいちばん下に敷く
  if (last) lines.append(svg('polyline', { class: 'last', points: pointsOf(last.left, y) }));
  lines.append(
    svg('polyline', {
      class: 'plan',
      points: [0, PLAN_HOURS, GAME_HOURS].map((hour) => `${hour},${y(planAt(total, hour))}`).join(' '),
    }),
    svg('polyline', { class: 'left', points: pointsOf(left, y) }),
  );

  const unseen = plot('unseen-count', MEMBERS.length);
  hidden.forEach((count, hour) => {
    if (count)
      unseen.append(svg('rect', { x: hour, y: MEMBERS.length - count, width: 1, height: count }));
  });

  const chart = el('div', 'burndown-chart');
  const scale = el('div', 'scale');
  for (let at = 0; at < total; at += GRID_HOURS) {
    const label = el('span', '', String(at));
    label.style.bottom = `${(at / total) * 100}%`;
    scale.append(label);
  }
  const days = el('div', 'burndown-days');
  const played = cardsDone.length;
  for (let day = 1; day <= BALANCE.days; day++) {
    if (day > played) {
      days.append(el('span', '', weekdayOf(day)));
      continue;
    }
    const pick = () => show(day);
    const node = button(weekdayOf(day), pick);
    node.addEventListener('pointerenter', pick);
    node.addEventListener('focus', pick);
    node.setAttribute('aria-label', Object.values(sayOn(day)).join('。'));
    days.append(node);
  }
  days.addEventListener('pointerleave', () => show(played));
  show(played);

  // 線が隠れないように、日の区切りと押せる範囲を先に敷く
  chart.append(days, scale, lines, unseen);
  root.append(
    readout,
    chart,
    el(
      'p',
      'note',
      `予定は、1日の余裕をみて、${weekName(term, weekOf(BALANCE.days))}の木曜までに終える線です。本当の残りが横ばいのところでは、仕事が進んでいません。下の黒い山は、そのとき解ける人に見えていなかった困りごとの数です`,
    ),
  );
  return root;
}
