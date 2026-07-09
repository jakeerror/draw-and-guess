// Типы протокола клиент<->сервер.
// ВНИМАНИЕ: файл продублирован в server/src/game/protocol.ts — правки вносить в оба (см. DECISIONS.md §7).

export type Phase = 'lobby' | 'choosing' | 'drawing' | 'roundEnd' | 'gameEnd';

/** Штрих: цвет, толщина, точки [x1,y1,x2,y2,...] в сетке 1000x750 */
export interface Stroke {
  c: string;
  w: number;
  p: number[];
}

export interface Settings {
  totalRounds: number;
  drawSeconds: number;
}

export interface PlayerView {
  id: string;
  name: string;
  score: number;
  connected: boolean;
  hasGuessed: boolean;
}

/** Персональная проекция состояния комнаты — у художника и угадывающих она разная */
export interface RoomStateView {
  code: string;
  phase: Phase;
  round: number;
  totalRounds: number;
  settings: Settings;
  hostId: string;
  drawerId: string | null;
  you: string;
  players: PlayerView[];
  word: string | null;
  wordOptions: string[] | null;
  phaseEndsAt: number | null;
}

export interface ChatMessage {
  kind: 'chat' | 'system' | 'correct' | 'close';
  name?: string;
  text: string;
}

export interface JoinAck {
  ok: boolean;
  error?: string;
  playerId?: string;
  token?: string;
  code?: string;
  strokes?: Stroke[];
}

export const CANVAS_W = 1000;
export const CANVAS_H = 750;
