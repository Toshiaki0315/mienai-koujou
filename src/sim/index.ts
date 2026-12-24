// シミュレーションの入口。画面と合格テストは、ここと types.ts だけを使う。
// どの関数も渡された state を書き換えず、新しい state を返す。

export { checkMember, wasOpenAt } from './check';
export { createFactory, createGame } from './create';
export { playDay } from './day';
export { getResult } from './result';
