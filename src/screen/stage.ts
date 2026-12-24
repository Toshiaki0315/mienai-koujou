// 工場の床と、その上に重ねる HTML（場所の名前、吹き出し、人と場所を選ぶボタン）

import { MEMBERS } from '../sim/balance';
import type { MemberId, SpotId } from '../sim/types';
import { WIDE, type Camera } from './camera';
import { button, el } from './dom';
import { Floor, MEMBER_COLOR, type Scene } from './floor';
import { COLS, ROWS, SEAT, SPOT, type Point } from './layout';
import type { Issue } from './words';
import { MEMBER_NAME, MEMBER_ROLE, san, SPOT_NAME, TOOL_NAME } from './words';

/** 吹き出し。issue が null なら「順調です」。post は、声ではなくチャットへの書き込み */
export interface Speech {
  type: 'speech' | 'post';
  member: MemberId;
  issue: Issue | null;
}

export class Stage {
  readonly root = el('div', 'stage');
  /** 床と、その上に重ねるもの。見せ場では、まとめて寄る */
  private readonly view = el('div', 'view');
  private readonly labels = nameLabels();
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly bubbles = el('div', 'bubbles');
  private readonly spots = el('div', 'spots');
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
      node.style.setProperty('--who', MEMBER_COLOR[member]);
      this.people.append(node);
      return node;
    };
    this.personButtons = {
      sato: personButton('sato'),
      tanaka: personButton('tanaka'),
      suzuki: personButton('suzuki'),
    };
    this.people.hidden = true;
    this.view.append(this.canvas, this.labels, this.people, this.spots, this.bubbles);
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
    this.floor.draw(scene);
    this.lookAt(this.calm.matches ? WIDE : camera);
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

  /** 場を置く場所のボタンを出す。選べない場所には出さない */
  showSpots(spots: readonly SpotId[], chosen: SpotId | null, onPick: (spot: SpotId) => void): void {
    this.spots.replaceChildren(
      ...spots.map((spot) => {
        const node = button('', () => onPick(spot));
        place(node, SPOT[spot]);
        node.setAttribute('aria-label', `${SPOT_NAME[spot]}に置く`);
        node.setAttribute('aria-pressed', String(spot === chosen));
        return node;
      }),
    );
  }

  private toPixels({ x, y }: Point): Point {
    return { x: (x + 0.5) * this.floor.cell, y: (y + 0.5) * this.floor.cell };
  }

  private showSpeeches(speeches: readonly Speech[], pointOf: (member: MemberId) => Point): void {
    const key = speeches.map((s) => `${s.type}-${s.member}-${s.issue?.text}`).join();
    const points = speeches.map((s) => pointOf(s.member));
    // チャットは歩きながらも書けるので、吹き出しも一緒に動かす
    if (key === this.shownSpeeches) {
      if (speeches.some((s) => s.type === 'post')) this.placeBubbles(points);
      return;
    }
    this.shownSpeeches = key;
    this.bubbles.replaceChildren(
      ...speeches.map(({ type, member, issue }) => {
        const bubble = el('p', type === 'post' ? 'bubble post' : 'bubble');
        bubble.append(el('b', '', MEMBER_NAME[member]), issue?.text ?? '順調です');
        if (type === 'post') bubble.prepend(el('small', '', TOOL_NAME.chat));
        bubble.style.setProperty('--who', MEMBER_COLOR[member]);
        return bubble;
      }),
    );
    this.placeBubbles(points);
  }

  /** 吹き出しを頭の上に出す。床からはみ出さず、重ならないように動かす */
  private placeBubbles(points: readonly Point[]): void {
    const { cell } = this.floor;
    const gap = 6;
    const placed: DOMRect[] = [];
    [...this.bubbles.children].forEach((node, i) => {
      const bubble = node as HTMLElement;
      const { offsetWidth: w, offsetHeight: h } = bubble;
      const { x, y } = this.toPixels(points[i]!);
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
        top = y + 0.6 * cell;
        for (let hit = hits(top); hit; hit = hits(top)) top = hit.bottom + gap * 1.5;
      }
      top = Math.min(top, ROWS * cell - h - gap);
      bubble.style.transform = `translate(${left}px, ${top}px)`;
      placed.push(new DOMRect(left, top, w, h));
    });
  }
}

function place(node: HTMLElement, { x, y }: Point): void {
  node.style.left = `${((x + 0.5) / COLS) * 100}%`;
  node.style.top = `${((y + 0.5) / ROWS) * 100}%`;
}

function nameLabels(): HTMLElement {
  const layer = el('div', 'labels');
  const add = (point: Point, text: string, kind: string) => {
    const label = el('span', kind, text);
    place(label, point);
    layer.append(label);
  };
  for (const [spot, { x, y }] of Object.entries(SPOT))
    add({ x, y: y > 5 ? y + 0.68 : y - 0.67 }, SPOT_NAME[spot as SpotId], 'spot');
  for (const m of MEMBERS)
    add(
      { x: SEAT[m].x, y: SEAT[m].y > 5 ? 9.2 : 1.67 },
      `${MEMBER_NAME[m]}（${MEMBER_ROLE[m]}）`,
      'seat',
    );
  return layer;
}
