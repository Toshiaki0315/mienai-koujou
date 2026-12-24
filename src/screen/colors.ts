// 床の絵と、画面の部品で使う色

import type { MemberId } from '../sim/types';

/** 部署ごとに近い色合い、同じ部署の2人は濃さで分ける。足あとは色だけなので、色覚の違いがあっても見分けられる組にした */
export const MEMBER_COLOR: Readonly<Record<MemberId, string>> = {
  sato: '#c48225',
  takahashi: '#7b4c00',
  tanaka: '#2043a3',
  ito: '#3496ef',
  suzuki: '#811968',
  watanabe: '#d066b1',
};

/** 名前の横の印などを、その人の色にする。使うところは style.css の --who */
export const setWho = (node: HTMLElement, member: MemberId): void =>
  node.style.setProperty('--who', MEMBER_COLOR[member]);

/** 床の絵の色 */
export const COLOR = {
  ink: '#22302f',
  floor: '#e9e6db',
  grid: '#ddd9cb',
  corridor: '#f6f4ec',
  corridorLine: '#cfcab8',
  line: '#dfe3d6',
  office: '#dbe3e8',
  lab: '#e6e0e8',
  meeting: '#e3ddd0',
  wall: '#8d9490',
  desk: '#b9a88a',
  deskTop: '#cdbd9f',
  machine: '#93a09b',
  machineDark: '#6d7a76',
  water: '#8fc3d6',
  hazard: '#e3b23c',
  paper: '#fffdf6',
  ok: '#3f8f6b',
  stuck: '#c8402f',
  lamp: '#f0a51e',
  lampOff: '#b8b3a3',
} as const;
