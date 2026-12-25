// 工場の床と、その上に重ねる HTML（場所の名前、吹き出し、人と場所を選ぶボタン）

import { forEachMember, MEMBERS } from '../sim/balance';
import type { DeptId, MemberId, RetroNote, SpotId, SpotTool } from '../sim/types';
import { WIDE, type Camera } from './camera';
import { setWho } from './colors';
import { button, el, prefersCalm } from './dom';
import { Floor, type Scene } from './floor';
import { CHAIRS, COLS, DEPT_LABEL, ROWS, SEAT, SPOT, type Point } from './layout';
import type { Issue } from './words';
import {
  DEPT_NAME,
  ELSEWHERE,
  MEMBER_NAME,
  rangeWords,
  retroWords,
  san,
  SPOT_NAME,
  TOOL_NAME,
} from './words';

/** 吹き出し。issue が null なら「順調です」か「別のボードに書きました」。post は、声ではなくチャットへの書き込み */
interface Trouble {
  type: 'speech' | 'post';
  member: MemberId;
  issue: Issue | null;
  elsewhere?: boolean;
}

/** retro は、ふりかえりで全員で考えていること */
export type Speech = Trouble | { type: 'retro'; note: RetroNote };

/** 吹き出しを出す相手の位置。上に入らなければ、下に出す */
interface Anchor {
  x: number;
  top: number;
  bottom: number;
}

/** ふりかえりの吹き出しは、机を囲む全員をよけて出す */
const AROUND_TABLE: Anchor = {
  x: CHAIRS.reduce((sum, c) => sum + c.x, 0) / CHAIRS.length,
  top: Math.min(...CHAIRS.map((c) => c.y)),
  bottom: Math.max(...CHAIRS.map((c) => c.y)),
};

export class Stage {
  readonly root = el('div', 'stage');
  /** 床と、その上に重ねるもの。見せ場では、まとめて寄る */
  private readonly view = el('div', 'view');
  private readonly seatNames = forEachMember((m) => el('span', 'seat', MEMBER_NAME[m]));
  private readonly labels = nameLabels(this.seatNames);
  private readonly bubbles = el('div', 'bubbles');
  private readonly spots = el('div', 'spots');
  /** 一覧で触れている場所か、動かす場が今ある場所 */
  private readonly mark = el('i', 'spot-mark');
  private readonly people = el('div', 'people');
  private readonly personButtons: Record<MemberId, HTMLButtonElement>;
  private readonly canvas = el('canvas');
  private readonly floor = new Floor(this.canvas);
  private shownSpeeches = '';

  constructor(onResize: () => void, onPersonPressed: (member: MemberId) => void) {
    this.canvas.setAttribute('role', 'img');
    const personButton = (member: MemberId) => {
      const node = button('', () => onPersonPressed(member));
      node.setAttribute('aria-label', `${san(member)}を近くで確かめる`);
      setWho(node, member);
      this.people.append(node);
      return node;
    };
    this.personButtons = forEachMember(personButton);
    this.people.hidden = true;
    this.mark.hidden = true;
    this.view.append(this.canvas, this.labels, this.people, this.mark, this.spots, this.bubbles);
    this.root.append(this.view);
    new ResizeObserver(() => {
      this.floor.resize(this.root.clientWidth);
      this.shownSpeeches = '';
      onResize();
    }).observe(this.root);
  }

  /** 画面を読み上げる人に、床の様子を伝えることば */
  describe(text: string): void {
    this.canvas.setAttribute('aria-label', text);
  }

  draw(scene: Scene, speeches: readonly Speech[] = [], camera: Camera = WIDE): void {
    const calm = prefersCalm();
    this.floor.draw(scene, calm);
    this.lookAt(calm ? WIDE : camera);
    this.labels.style.opacity = String(1 - (scene.focus?.amount ?? 0) * 0.55);
    const { poses } = scene;
    if (!poses) return;
    if (!this.people.hidden)
      for (const m of MEMBERS) {
        const { x, y } = this.toPixels({ x: poses[m].point.x, y: poses[m].point.y - 0.1 });
        this.personButtons[m].style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      }
    this.showSpeeches(speeches, (m) => poses[m].point);
  }

  private lookAt({ left, top, scale }: Camera): void {
    const { cell } = this.floor;
    this.view.style.transform =
      scale === 1 ? '' : `scale(${scale}) translate(${-left * cell}px, ${-top * cell}px)`;
  }

  /** 人を押せるようにするか */
  allowPeople(allowed: boolean): void {
    this.people.hidden = !allowed;
  }

  /** 出張中の人を、席の名前で示す。いない人は押せない */
  showAway(away: readonly MemberId[]): void {
    for (const m of MEMBERS) {
      const isAway = away.includes(m);
      this.personButtons[m].hidden = isAway;
      this.seatNames[m].textContent = isAway ? `${MEMBER_NAME[m]}（出張中）` : MEMBER_NAME[m];
    }
  }

  /** 場を置く場所のボタンを出す。選べない場所には出さない。あんどんなら、どこまで聞こえるかを添える */
  showSpots(tool: SpotTool, spots: readonly SpotId[], onPick: (spot: SpotId) => void): void {
    this.spots.replaceChildren(
      ...spots.map((spot) => {
        const node = button('', () => onPick(spot));
        place(node, SPOT[spot]);
        const range = tool === 'andon' ? rangeWords(spot) : null;
        if (range) node.append(el('small', '', range.short));
        node.classList.toggle('name-below', isNameBelow(spot));
        node.setAttribute('aria-label', `${SPOT_NAME[spot]}に置く${range ? `。${range.long}` : ''}`);
        return node;
      }),
    );
  }

  /** 場所のボタンを、すべて消す */
  hideSpots(): void {
    this.spots.replaceChildren();
  }

  /** 場所を選ぶボタンの1つめへ、キーボードの位置を移す */
  focusSpots(): void {
    this.spots.querySelector('button')?.focus({ preventScroll: true });
  }

  /** 置いてある場を、床の上で押せるようにする。押すと、一覧のその行へ移る */
  showPlaced(spots: readonly { spot: SpotId; name: string }[], onPick: (spot: SpotId) => void): void {
    this.spots.replaceChildren(
      ...spots.map(({ spot, name: placed }) => {
        const node = button('', () => onPick(spot));
        node.className = 'placed-here';
        place(node, SPOT[spot]);
        node.setAttribute('aria-label', `${SPOT_NAME[spot]}の${placed}を、一覧で選ぶ`);
        return node;
      }),
    );
  }

  /** 1か所を枠で示す。null なら消す */
  markSpot(spot: SpotId | null): void {
    this.mark.hidden = spot === null;
    if (spot) place(this.mark, SPOT[spot]);
  }

  private toPixels({ x, y }: Point): Point {
    return { x: (x + 0.5) * this.floor.cell, y: (y + 0.5) * this.floor.cell };
  }

  private showSpeeches(speeches: readonly Speech[], pointOf: (member: MemberId) => Point): void {
    const retros = speeches.filter((s) => s.type === 'retro');
    const reports = speeches.filter((s) => s.type !== 'retro');
    const key = [
      ...reports.map((s) => `${s.type}-${s.member}-${s.issue?.text}-${s.elsewhere}`),
      ...retros.map((s) => `${s.type}-${s.note.concern}`),
    ].join();
    // 「順調です」は、1つの吹き出しにまとめる。6人ぶん並べると、困りごとが埋もれてしまう
    const together = [
      { words: ELSEWHERE, said: reports.filter((s) => s.elsewhere) },
      { words: '順調です', said: reports.filter((s) => !s.issue && !s.elsewhere) },
    ].filter(({ said }) => said.length);
    const troubled = reports.filter((s) => s.issue);
    // 会の吹き出しは、集まっている人たちの上か下に出す。話している人の顔を隠さない
    const ys = reports.map((s) => pointOf(s.member).y);
    const anchorOf = ({ type, member }: Trouble): Anchor => {
      const { x, y } = pointOf(member);
      return type === 'post'
        ? { x, top: y, bottom: y }
        : { x, top: Math.min(...ys), bottom: Math.max(...ys) };
    };
    const anchors = [...retros.map(() => AROUND_TABLE), ...troubled.map(anchorOf)];
    for (const { said } of together) {
      const xs = said.map((s) => pointOf(s.member).x);
      anchors.push({ ...anchorOf(said[0]!), x: xs.reduce((a, b) => a + b) / xs.length });
    }
    // チャットは歩きながらも書けるので、吹き出しも一緒に動かす
    if (key === this.shownSpeeches) {
      if (speeches.some((s) => s.type === 'post')) this.placeBubbles(anchors);
      return;
    }
    this.shownSpeeches = key;
    this.bubbles.replaceChildren(
      ...retros.map(retroBubble),
      ...troubled.map(({ type, member, issue }) => {
        const bubble = el('p', type === 'post' ? 'bubble post' : 'bubble');
        bubble.append(name(member), issue!.text);
        if (type === 'post') bubble.prepend(el('small', '', TOOL_NAME.chat));
        setWho(bubble, member);
        return bubble;
      }),
      ...together.map(({ words, said }) => sharedBubble(words, said.map((s) => s.member))),
    );
    this.placeBubbles(anchors);
  }

  /** 吹き出しを頭の上に出す。床からはみ出さず、重ならないように動かす */
  private placeBubbles(anchors: readonly Anchor[]): void {
    const { cell } = this.floor;
    const gap = 6;
    const placed: DOMRect[] = [];
    [...this.bubbles.children].forEach((node, i) => {
      const bubble = node as HTMLElement;
      const { offsetWidth: w, offsetHeight: h } = bubble;
      const anchor = anchors[i]!;
      const { x, y } = this.toPixels({ x: anchor.x, y: anchor.top });
      const left = Math.max(gap, Math.min(COLS * cell - w - gap, x - w / 2));
      const hits = (top: number) =>
        placed.find(
          (p) =>
            left < p.right + gap &&
            p.left < left + w + gap &&
            top < p.bottom + gap &&
            p.top < top + h + gap,
        );
      let top = y - Math.max(cell, 34) - h;
      for (let hit = hits(top); hit; hit = hits(top)) top = hit.top - h - gap;
      if (top < gap) {
        top = this.toPixels({ x: anchor.x, y: anchor.bottom }).y + 0.6 * cell;
        for (let hit = hits(top); hit; hit = hits(top)) top = hit.bottom + gap * 1.5;
      }
      top = Math.min(top, ROWS * cell - h - gap);
      bubble.style.transform = `translate(${left}px, ${top}px)`;
      placed.push(new DOMRect(left, top, w, h));
    });
  }
}

/** ふりかえりで考えていること。課題の下に、導入したいツールを添える */
function retroBubble({ note }: { note: RetroNote }): HTMLElement {
  const { issue, wish } = retroWords(note);
  const bubble = el('p', 'bubble retro');
  bubble.append(el('small', '', '課題'), issue);
  if (wish) bubble.append(el('small', '', wish.label), wish.text);
  return bubble;
}

function name(member: MemberId): HTMLElement {
  const node = el('b', '', MEMBER_NAME[member]);
  setWho(node, member);
  return node;
}

/** 何人かが同じことを言ったときの、1つの吹き出し */
function sharedBubble(words: string, members: readonly MemberId[]): HTMLElement {
  const bubble = el('p', 'bubble fine');
  bubble.append(...members.map(name), el('span', '', words));
  return bubble;
}

/** 場所の名前を、下に出すか。下の列では、廊下から来る人に重ならないように下へ出す */
const isNameBelow = (spot: SpotId) => SPOT[spot].y > 5;

function place(node: HTMLElement, { x, y }: Point): void {
  node.style.left = `${((x + 0.5) / COLS) * 100}%`;
  node.style.top = `${((y + 0.5) / ROWS) * 100}%`;
}

function nameLabels(seatNames: Readonly<Record<MemberId, HTMLElement>>): HTMLElement {
  const layer = el('div', 'labels');
  const put = (label: HTMLElement, point: Point) => {
    place(label, point);
    layer.append(label);
  };
  const add = (point: Point, text: string, kind: string) => put(el('span', kind, text), point);
  for (const [spot, { x, y }] of Object.entries(SPOT))
    add({ x, y: y + (isNameBelow(spot as SpotId) ? 0.68 : -0.67) }, SPOT_NAME[spot as SpotId], 'spot');
  for (const [dept, point] of Object.entries(DEPT_LABEL))
    add(point, DEPT_NAME[dept as DeptId], 'dept');
  // 上の列では机が人の後ろにあるので、名前はその上に出す
  for (const m of MEMBERS)
    put(seatNames[m], { x: SEAT[m].x, y: SEAT[m].y > 5 ? 9.2 : 0.12 });
  return layer;
}
