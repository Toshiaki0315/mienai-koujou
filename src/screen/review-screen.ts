// 答え合わせの画面（SPEC.md 7.6）。1週間を描いてから、2つの時間を並べ、問いかけて終わる

import { BALANCE, MEMBERS } from '../sim/balance';
import type { ChallengeId, MemberId } from '../sim/types';
import { barList, type BarRow } from './bars';
import { CHALLENGE } from './briefing';
import { burndownChart } from './burndown';
import { setWho } from './colors';
import { button, el, primaryButton, setText } from './dom';
import { HINTS, isInUse, situationsOf, TOOL_GUIDE } from './hints';
import { FrameClock } from './playback';
import {
  CAUSES,
  drawAt,
  OVERHEADS,
  totalOf,
  WEEK_HOURS,
  type Burndown,
  type Sight,
  type Span,
  type Trouble,
  type Week,
  type WeekReview,
} from './review';
import {
  ACTIVITY_LABEL,
  CAUSE_LABEL,
  challengeSentence,
  END_LABEL,
  gapSentence,
  guessSentence,
  hoursLabel,
  OVERHEAD_LABEL,
  reasonSentence,
  sinceLabel,
} from './review-words';
import { MEMBER_NAME, san, TOOL_NAME, weekdayOf } from './words';

const ACTIVITIES = ['work', 'stuck', 'help', 'done'] as const;

/** 答え合わせに添えるもの */
export interface ReviewContext {
  challenge: ChallengeId;
  /** 金曜の夕方に選んだ見立て。選んでいなければ null */
  guess: MemberId | null;
}

/** before は先週の答え合わせ。1週目なら null。last は、前回同じ工場を遊んだときの残りの仕事 */
export function reviewScreen(
  review: WeekReview,
  { challenge, guess }: ReviewContext,
  before: WeekReview | null,
  last: Burndown | null,
  nextLabel: string,
  onNext: () => void,
): HTMLElement {
  const { week } = review;
  const root = el('main', 'review');
  const caption = el('p', 'caption');
  caption.setAttribute('aria-live', 'polite');
  const { chart, segments } = weekChart(review, (member, sight) =>
    setText(caption, sentenceOf(member, sight, week)),
  );
  // 描き終えるまでは、帯を選べない。添えることばと混ざらないようにする
  chart.inert = true;
  const skip = button('最後まで描く', () => finish());
  const after = el('div', 'after');
  after.hidden = true;

  const next = primaryButton(nextLabel, onNext);
  after.append(
    findings(review, challenge, guess),
    burndownChart(review.burndown, last),
    totals(review, before),
    troubleList(review.troubles, week),
    hintList(review),
  );
  // 10日目のあとには来週がないので、問いかけは結果の画面にゆずる
  if (week === 1) after.append(el('p', 'question', '来週、何を見えるようにしますか？'));
  after.append(next);

  const header = el('header', 'review-head');
  header.append(
    el('h1', '', '答え合わせ'),
    el('p', '', `第${week}週の、本当の動きです。止まっていたことは、解ける人に見えていたでしょうか。`),
  );
  root.append(header, legend(), chart, caption, skip, after);

  let isDone = false;
  const finish = () => {
    if (isDone) return;
    isDone = true;
    chart.style.setProperty('--drawn', '1');
    chart.classList.add('drawn');
    chart.inert = false;
    for (const node of segments.values()) node.classList.remove('now');
    const hasGap = MEMBERS.some((m) => review.people[m].sight.some((s) => s.reason));
    setText(
      caption,
      hasGap
        ? '「見えていなかった」の帯を押すと、理由を読めます'
        : 'この週は、止まっていたことがすべて見えていました',
    );
    skip.hidden = true;
    after.hidden = false;
    next.focus({ preventScroll: true });
  };

  let seconds = 0;
  const clock = new FrameClock();
  const frame = (now: number) => {
    if (isDone || !root.isConnected) return;
    requestAnimationFrame(frame);
    seconds += clock.measure(now);
    const { hour, gap, paused, done } = drawAt(review.gaps, seconds);
    if (done) {
      finish();
      return;
    }
    chart.style.setProperty('--drawn', String(hour / WEEK_HOURS));
    for (const [key, node] of segments)
      node.classList.toggle('now', paused && key === keyOf(gap!.member, gap!));
    if (gap) setText(caption, gapSentence(gap, week));
  };
  requestAnimationFrame(frame);
  return root;
}

/** 見立ての答えと、工場の課題の様子 */
function findings(
  review: WeekReview,
  challenge: ChallengeId,
  guess: MemberId | null,
): HTMLElement {
  const node = el('section', 'findings');
  const row = (label: string, title: string, text: string) => {
    const item = el('div');
    const words = el('p');
    if (title) words.append(el('b', '', title));
    words.append(text);
    item.append(el('h2', '', label), words);
    return item;
  };
  node.append(
    row('見立て', '', guessSentence(review, guess)),
    row('工場の課題', CHALLENGE[challenge].title, challengeSentence(review, challenge)),
  );
  return node;
}

const keyOf = (member: MemberId, { from }: Span) => `${member}-${from}`;

const sentenceOf = (member: MemberId, { since, reason }: Sight, week: Week) =>
  reason
    ? gapSentence({ member, since, reason }, week)
    : `${sinceLabel(since, week)}からの${san(member)}の困りごとは、解ける人に見えていました`;

function legend(): HTMLElement {
  const list = el('ul', 'legend');
  const entry = (className: string, text: string) => {
    const item = el('li', '', text);
    item.prepend(el('i', className));
    return item;
  };
  list.append(
    ...ACTIVITIES.map((a) => entry(a, ACTIVITY_LABEL[a])),
    entry('seen', '見えていた'),
    entry('unseen', '見えていなかった'),
  );
  return list;
}

/** 1人につき2段の帯。上は本当の動き、下は、止まっているあいだ解ける人に見えていたか */
function weekChart({ people, week }: WeekReview, onPick: (member: MemberId, sight: Sight) => void) {
  const chart = el('div', 'week-chart');
  chart.style.setProperty('--drawn', '0');
  const days = el('div', 'week-days');
  const firstDay = (week - 1) * BALANCE.daysPerWeek + 1;
  days.append(
    ...Array.from({ length: BALANCE.daysPerWeek }, (_, i) => el('span', '', weekdayOf(firstDay + i))),
  );
  chart.append(days, el('div', 'week-lines'));

  const segments = new Map<string, HTMLElement>();
  const place = <T extends HTMLElement>(node: T, { from, to }: Span): T => {
    node.style.left = `${(from / WEEK_HOURS) * 100}%`;
    node.style.width = `${((to - from) / WEEK_HOURS) * 100}%`;
    return node;
  };
  for (const member of MEMBERS) {
    const { activity, sight } = people[member];
    const name = el('b', 'who first', MEMBER_NAME[member]);
    setWho(name, member);

    const moves = el('div', 'lane first');
    moves.setAttribute('role', 'img');
    const spent = ACTIVITIES.flatMap((a) => {
      const hours = activity.filter((s) => s.kind === a).reduce((n, s) => n + s.to - s.from, 0);
      return hours ? [`${ACTIVITY_LABEL[a]}${hoursLabel(hours)}`] : [];
    });
    moves.setAttribute('aria-label', `${san(member)}の本当の動き。${spent.join('、')}`);
    moves.append(...activity.map((s) => place(el('i', s.kind), s)));

    const sights = el('div', 'lane');
    for (const s of sight) {
      const pick = () => onPick(member, s);
      const node = place(button('', pick), s);
      node.addEventListener('pointerenter', pick);
      node.addEventListener('focus', pick);
      node.className = s.reason ? 'unseen' : 'seen';
      node.setAttribute('aria-label', sentenceOf(member, s, week));
      segments.set(keyOf(member, s), node);
      sights.append(node);
    }
    chart.append(
      name,
      el('span', 'lane-name first', '本当の動き'),
      moves,
      el('span', 'lane-name', '解ける人には'),
      sights,
    );
  }
  return { chart, segments };
}

/** 見えなかった時間と、場に使った時間。同じ目盛りで並べる */
function totals(review: WeekReview, before: WeekReview | null): HTMLElement {
  const rowsOf = <K extends string>(
    keys: readonly K[],
    labels: Readonly<Record<K, string>>,
    now: Record<K, number>,
    last: Record<K, number> | undefined,
  ): BarRow[] =>
    keys
      .filter((k) => now[k] > 0 || (last && last[k] > 0))
      .map((k) => ({ label: labels[k], hours: now[k], before: last ? last[k] : null }));
  const hidden = rowsOf(CAUSES, CAUSE_LABEL, review.hidden, before?.hidden);
  const overhead = rowsOf(OVERHEADS, OVERHEAD_LABEL, review.overhead, before?.overhead);
  const max = Math.max(...[...hidden, ...overhead].flatMap((r) => [r.hours, r.before ?? 0]), 0);

  const column = (
    className: string,
    title: string,
    note: string,
    rows: BarRow[],
    total: number,
    lastTotal: number | null,
  ) => {
    const section = el('section', className);
    const head = el('h2', '', title);
    head.append(el('strong', '', hoursLabel(total)));
    if (lastTotal !== null) head.append(el('small', '', `先週は${hoursLabel(lastTotal)}`));
    section.append(head, el('p', 'note', note));
    section.append(rows.length ? barList(rows, max) : el('p', '', 'ありませんでした'));
    return section;
  };
  const node = el('div', 'totals');
  node.append(
    column(
      'hidden-hours',
      '見えなかった時間',
      '解ける人が知らないまま過ぎた時間。困りごと1件ごとに数えました',
      hidden,
      totalOf(review.hidden),
      before && totalOf(before.hidden),
    ),
    column(
      'overhead-hours',
      '場に使った時間',
      `${MEMBERS.length}人が場のために手を止めた時間の合計`,
      overhead,
      totalOf(review.overhead),
      before && totalOf(before.overhead),
    ),
  );
  return node;
}

/** その週に起きたことに合う場と、場ごとの使いどころ */
function hintList(review: WeekReview): HTMLElement {
  const section = el('section', 'hints');
  section.append(
    el('h2', '', 'こういうときには、この場'),
    el('p', 'note', '場は、増やすほどよいわけではありません。いまの場のまま見守るのも、1つの手です'),
  );
  const list = el('ul');
  for (const situation of situationsOf(review)) {
    const { when, hints } = HINTS[situation];
    const item = el('li');
    const options = el('ul');
    for (const { tool, title, text } of hints) {
      const option = el('li');
      const name = el('b', '', title);
      if (tool && isInUse(review.tools, tool)) name.append(el('small', '', 'いまある場'));
      option.append(name, el('span', '', text));
      options.append(option);
    }
    item.append(el('p', 'situation', when), options);
    list.append(item);
  }
  if (list.childElementCount) section.append(list);

  const guide = el('details', 'tool-guide');
  guide.append(el('summary', '', `${TOOL_GUIDE.length}つの場の使いどころを見る`));
  const tools = el('dl');
  for (const { tool, good, careful } of TOOL_GUIDE) {
    const said = el('dd');
    said.append(el('p', '', good), el('p', 'note', `気をつけること：${careful}`));
    tools.append(el('dt', '', TOOL_NAME[tool]), said);
  }
  guide.append(tools);
  section.append(guide);
  return section;
}

function troubleList(troubles: readonly Trouble[], week: Week): HTMLElement {
  const details = el('details', 'troubles');
  details.append(el('summary', '', `困りごとを1件ずつ見る（${troubles.length}件）`));
  const list = el('ul');
  for (const { owner, issue, since, hiddenHours, reason, end } of troubles) {
    const item = el('li');
    const sight = reason
      ? `見えなかった時間は${hoursLabel(hiddenHours)}。${reasonSentence(reason)}`
      : 'ずっと、解ける人に見えていました';
    item.append(
      el('span', 'when', `${sinceLabel(since, week)}から`),
      el('b', '', `${san(owner)}「${issue.text}」`),
      el('p', '', `${sight}（解ける人：${san(issue.askTo)}）`),
      el('span', 'end', END_LABEL[end]),
    );
    list.append(item);
  }
  details.append(list);
  return details;
}
