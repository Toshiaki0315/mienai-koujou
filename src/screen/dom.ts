// HTML の部品を作る小さな道具

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function button(text: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', '', text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** その画面で、次に進むボタン。1つの画面に1つだけ置く */
export function primaryButton(text: string, onClick: () => void): HTMLButtonElement {
  const node = button(text, onClick);
  node.className = 'primary';
  return node;
}

/** 動きを減らす設定にしているか */
export const prefersCalm = (): boolean =>
  matchMedia('(prefers-reduced-motion: reduce)').matches;

export function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}
