// 助けに行くときと、解けたときの短い音。音の素材は使わず、その場で作る。

let audio: AudioContext | null = null;

/** ブラウザは人が操作するまで音を出せないので、ボタンを押したときに呼ぶ */
export function prepareSound(): void {
  if (typeof AudioContext === 'undefined') return;
  audio ??= new AudioContext();
  void audio.resume().catch(() => {});
}

interface Note {
  frequency: number;
  /** 鳴らし始めるまでの秒数 */
  at: number;
  seconds: number;
  volume: number;
}

/** 気づいて立ち上がる音。解けた音より小さく、軽くする */
const NOTICE: readonly Note[] = [
  { frequency: 587, at: 0, seconds: 0.12, volume: 0.05 },
  { frequency: 880, at: 0.07, seconds: 0.16, volume: 0.06 },
];

/** 解けた音。明るい和音を下から順に鳴らし、最後の音を少し残す */
const SOLVED: readonly Note[] = [
  { frequency: 523, at: 0, seconds: 0.3, volume: 0.08 },
  { frequency: 659, at: 0.08, seconds: 0.3, volume: 0.08 },
  { frequency: 784, at: 0.16, seconds: 0.32, volume: 0.08 },
  { frequency: 1047, at: 0.24, seconds: 0.6, volume: 0.1 },
];

export const playNoticeSound = () => play(NOTICE);
export const playSolvedSound = () => play(SOLVED);

function play(notes: readonly Note[]): void {
  if (audio?.state === 'running') schedule(audio, notes);
}

function schedule(context: BaseAudioContext, notes: readonly Note[]): void {
  for (const { frequency, at, seconds, volume } of notes) {
    const from = context.currentTime + at;
    const tone = context.createOscillator();
    const loudness = context.createGain();
    tone.type = 'triangle';
    tone.frequency.value = frequency;
    loudness.gain.setValueAtTime(0, from);
    loudness.gain.linearRampToValueAtTime(volume, from + 0.015);
    loudness.gain.exponentialRampToValueAtTime(0.0005, from + seconds);
    tone.connect(loudness).connect(context.destination);
    tone.start(from);
    tone.stop(from + seconds + 0.02);
  }
}
