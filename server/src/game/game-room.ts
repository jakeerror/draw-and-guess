import { randomUUID } from 'crypto';
import { Phase, RoomStateView, Settings, Stroke } from './protocol';
import { levenshtein, maskWord, normalizeGuess } from './text';
import { randomWords } from './words';

/**
 * Транспорт, через который комната общается с игроками.
 * GameRoom не знает про Socket.IO — см. DECISIONS.md §3.
 */
export interface RoomEmitter {
  toRoom(event: string, payload?: unknown): void;
  toPlayer(playerId: string, event: string, payload?: unknown): void;
  /** Разослать каждому подключённому сокету его stateFor(playerId) */
  syncState(): void;
}

export interface Player {
  id: string;
  token: string;
  name: string;
  score: number;
  connected: boolean;
  hasGuessed: boolean;
}

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;
export const CHOOSE_MS = 15_000;
export const ROUND_END_MS = 6_000;
const GUESS_POINTS = 100;
const DRAWER_POINTS = 30;
const MAX_STROKES = 5000;
const ALLOWED_ROUNDS = [1, 2, 3, 4, 5];
const ALLOWED_DRAW_SECONDS = [45, 60, 75, 90, 120];

export class GameRoom {
  players: Player[] = [];
  hostId = '';
  phase: Phase = 'lobby';
  settings: Settings = { totalRounds: 3, drawSeconds: 75 };
  round = 0;
  drawerId: string | null = null;
  word: string | null = null;
  wordOptions: string[] = [];
  strokes: Stroke[] = [];
  /** Когда все офлайн — метка для сборщика мусора комнат */
  emptySince: number | null = Date.now();

  private drawerQueue: string[] = [];
  private revealed = new Set<number>();
  private phaseEndsAt: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly code: string,
    private readonly emitter: RoomEmitter,
  ) {}

  // ---------- игроки ----------

  join(
    name: string,
    token?: string,
  ): { player: Player; reconnected: boolean } | { error: string } {
    if (token) {
      const existing = this.players.find((p) => p.token === token);
      if (existing) {
        existing.connected = true;
        this.touch();
        this.system(`${existing.name} снова в игре`);
        return { player: existing, reconnected: true };
      }
    }
    if (this.players.filter((p) => p.connected).length >= MAX_PLAYERS) {
      return { error: 'Комната заполнена' };
    }
    const player: Player = {
      id: randomUUID(),
      token: randomUUID(),
      name,
      score: 0,
      connected: true,
      hasGuessed: false,
    };
    this.players.push(player);
    if (!this.hostId) this.hostId = player.id;
    this.touch();
    this.system(`${name} присоединился`);
    return { player, reconnected: false };
  }

  disconnect(playerId: string): void {
    const player = this.players.find((p) => p.id === playerId);
    if (!player || !player.connected) return;
    player.connected = false;
    if (this.phase === 'lobby' || this.phase === 'gameEnd') {
      this.players = this.players.filter((p) => p.id !== playerId);
    } else {
      this.system(`${player.name} отключился`);
    }
    if (this.hostId === playerId) {
      const next = this.players.find((p) => p.connected);
      if (next) this.hostId = next.id;
    }
    this.touch();

    if (this.phase === 'choosing' || this.phase === 'drawing') {
      if (this.drawerId === playerId) {
        this.system('Художник вышел — ход пропущен');
        this.endTurn();
        return;
      }
      if (this.connectedCount() < MIN_PLAYERS) {
        this.system('Слишком мало игроков — игра завершена');
        this.finishGame();
        return;
      }
      if (this.checkAllGuessed()) return;
    }
    this.emitter.syncState();
  }

  /** Явный выход: игрок удаляется насовсем (в отличие от disconnect) */
  leave(playerId: string): void {
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return;
    this.players = this.players.filter((p) => p.id !== playerId);
    this.system(`${player.name} покинул комнату`);
    if (this.hostId === playerId) {
      const next = this.players.find((p) => p.connected);
      this.hostId = next ? next.id : '';
    }
    this.touch();

    if (this.phase === 'choosing' || this.phase === 'drawing') {
      if (this.drawerId === playerId) {
        this.system('Художник вышел — ход пропущен');
        this.endTurn();
        return;
      }
      if (this.connectedCount() < MIN_PLAYERS) {
        this.system('Слишком мало игроков — игра завершена');
        this.finishGame();
        return;
      }
      if (this.checkAllGuessed()) return;
    }
    this.emitter.syncState();
  }

  // ---------- лобби ----------

  setSettings(playerId: string, patch: Partial<Settings>): void {
    if (playerId !== this.hostId || this.phase !== 'lobby') return;
    if (patch.totalRounds && ALLOWED_ROUNDS.includes(patch.totalRounds)) {
      this.settings.totalRounds = patch.totalRounds;
    }
    if (patch.drawSeconds && ALLOWED_DRAW_SECONDS.includes(patch.drawSeconds)) {
      this.settings.drawSeconds = patch.drawSeconds;
    }
    this.emitter.syncState();
  }

  start(playerId: string): string | null {
    if (playerId !== this.hostId) return 'Начать игру может только хост';
    if (this.phase !== 'lobby') return 'Игра уже идёт';
    if (this.connectedCount() < MIN_PLAYERS) return 'Нужно минимум 2 игрока';
    for (const p of this.players) p.score = 0;
    this.round = 1;
    this.drawerQueue = this.shuffledConnectedIds();
    this.system(`Игра началась! Раунд 1 из ${this.settings.totalRounds}`);
    this.nextTurn();
    return null;
  }

  restart(playerId: string): void {
    if (playerId !== this.hostId || this.phase !== 'gameEnd') return;
    this.clearTimers();
    this.players = this.players.filter((p) => p.connected);
    for (const p of this.players) {
      p.score = 0;
      p.hasGuessed = false;
    }
    this.phase = 'lobby';
    this.round = 0;
    this.drawerId = null;
    this.word = null;
    this.strokes = [];
    this.phaseEndsAt = null;
    this.emitter.syncState();
  }

  // ---------- ход игры ----------

  private nextTurn(): void {
    this.clearTimers();
    let drawer: string | undefined;
    while (this.drawerQueue.length) {
      const id = this.drawerQueue.shift()!;
      if (this.players.find((p) => p.id === id)?.connected) {
        drawer = id;
        break;
      }
    }
    if (!drawer) {
      if (this.round >= this.settings.totalRounds) {
        this.finishGame();
        return;
      }
      this.round += 1;
      this.drawerQueue = this.shuffledConnectedIds();
      drawer = this.drawerQueue.shift();
      if (!drawer) {
        this.finishGame();
        return;
      }
      this.system(`Раунд ${this.round} из ${this.settings.totalRounds}`);
    }
    this.drawerId = drawer;
    this.word = null;
    this.wordOptions = randomWords(3);
    this.strokes = [];
    this.revealed.clear();
    for (const p of this.players) p.hasGuessed = false;
    this.phase = 'choosing';
    this.phaseEndsAt = Date.now() + CHOOSE_MS;
    this.timer = setTimeout(() => {
      // художник не выбрал — выбираем за него
      const word =
        this.wordOptions[Math.floor(Math.random() * this.wordOptions.length)];
      this.chooseWord(this.drawerId!, word);
    }, CHOOSE_MS);
    this.emitter.toRoom('draw:clear');
    this.emitter.syncState();
  }

  chooseWord(playerId: string, word: string, custom = false): void {
    if (this.phase !== 'choosing' || playerId !== this.drawerId) return;
    let chosen: string;
    if (custom) {
      // своё слово: 2–30 символов, только буквы, пробелы и дефисы
      const cleaned = word.trim().replace(/\s+/g, ' ').toLowerCase();
      if (!/^[а-яёa-z][а-яёa-z -]{0,28}[а-яёa-z]$/i.test(cleaned)) return;
      chosen = cleaned;
    } else {
      if (!this.wordOptions.includes(word)) return;
      chosen = word;
    }
    this.clearTimers();
    this.word = chosen;
    this.phase = 'drawing';
    const ms = this.settings.drawSeconds * 1000;
    this.phaseEndsAt = Date.now() + ms;
    this.timer = setTimeout(() => this.endTurn(), ms);
    this.hintTimer = setTimeout(() => this.revealHint(), ms / 2);
    const drawer = this.players.find((p) => p.id === playerId);
    this.system(`${drawer?.name ?? 'Художник'} рисует — угадывайте в чате!`);
    this.emitter.syncState();
  }

  addStroke(playerId: string, stroke: Stroke): void {
    if (this.phase !== 'drawing' || playerId !== this.drawerId) return;
    if (this.strokes.length >= MAX_STROKES) return;
    this.strokes.push(stroke);
    this.emitter.toRoom('draw:stroke', { stroke });
  }

  clearCanvas(playerId: string): void {
    if (this.phase !== 'drawing' || playerId !== this.drawerId) return;
    this.strokes = [];
    this.emitter.toRoom('draw:clear');
  }

  guess(playerId: string, rawText: string): void {
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return;
    const text = rawText.trim().slice(0, 120);
    if (!text) return;

    const drawingNow = this.phase === 'drawing' && this.word !== null;
    // художник не подсказывает
    if (drawingNow && playerId === this.drawerId) return;

    if (drawingNow) {
      const guess = normalizeGuess(text);
      const target = normalizeGuess(this.word!);
      if (!player.hasGuessed && guess === target) {
        const remaining = Math.max(
          0,
          Math.ceil(((this.phaseEndsAt ?? Date.now()) - Date.now()) / 1000),
        );
        const points = GUESS_POINTS + remaining;
        player.hasGuessed = true;
        player.score += points;
        const drawer = this.players.find((p) => p.id === this.drawerId);
        if (drawer) drawer.score += DRAWER_POINTS;
        this.emitter.toRoom('chat:message', {
          kind: 'correct',
          text: `${player.name} угадал слово! (+${points})`,
        });
        if (!this.checkAllGuessed()) this.emitter.syncState();
        return;
      }
      // не выдаём слово ни в каком виде, пока ход не кончился
      if (guess.includes(target)) return;
      if (!player.hasGuessed && levenshtein(guess, target) === 1) {
        this.emitter.toPlayer(playerId, 'chat:message', {
          kind: 'close',
          text: 'Почти! Проверьте написание',
        });
      }
    }
    this.emitter.toRoom('chat:message', {
      kind: 'chat',
      name: player.name,
      text,
    });
  }

  // ---------- внутреннее ----------

  private revealHint(): void {
    if (this.phase !== 'drawing' || !this.word) return;
    const hidden = [...this.word]
      .map((ch, i) => (/[а-яёa-z]/i.test(ch) && !this.revealed.has(i) ? i : -1))
      .filter((i) => i >= 0);
    if (hidden.length <= 1) return; // последнюю букву не открываем
    this.revealed.add(hidden[Math.floor(Math.random() * hidden.length)]);
    this.emitter.syncState();
  }

  private checkAllGuessed(): boolean {
    if (this.phase !== 'drawing') return false;
    const guessers = this.players.filter(
      (p) => p.connected && p.id !== this.drawerId,
    );
    if (guessers.length > 0 && guessers.every((p) => p.hasGuessed)) {
      this.system('Все угадали!');
      this.endTurn();
      return true;
    }
    return false;
  }

  private endTurn(): void {
    if (this.phase !== 'drawing' && this.phase !== 'choosing') return;
    this.clearTimers();
    this.phase = 'roundEnd';
    if (this.word) this.system(`Слово было: «${this.word}»`);
    this.phaseEndsAt = Date.now() + ROUND_END_MS;
    this.timer = setTimeout(() => this.nextTurn(), ROUND_END_MS);
    this.emitter.syncState();
  }

  private finishGame(): void {
    this.clearTimers();
    this.phase = 'gameEnd';
    this.drawerId = null;
    this.word = null;
    this.phaseEndsAt = null;
    const top = [...this.players].sort((a, b) => b.score - a.score)[0];
    if (top) {
      this.system(`Игра окончена! Победитель — ${top.name} (${top.score} очков)`);
    }
    this.emitter.syncState();
  }

  stateFor(playerId: string): RoomStateView {
    const wordVisible =
      playerId === this.drawerId ||
      this.phase === 'roundEnd' ||
      this.phase === 'gameEnd';
    return {
      code: this.code,
      phase: this.phase,
      round: this.round,
      totalRounds: this.settings.totalRounds,
      settings: { ...this.settings },
      hostId: this.hostId,
      drawerId: this.drawerId,
      you: playerId,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        score: p.score,
        connected: p.connected,
        hasGuessed: p.hasGuessed,
      })),
      word: this.word
        ? wordVisible
          ? this.word
          : maskWord(this.word, this.revealed)
        : null,
      wordOptions:
        this.phase === 'choosing' && playerId === this.drawerId
          ? [...this.wordOptions]
          : null,
      phaseEndsAt: this.phaseEndsAt,
    };
  }

  connectedCount(): number {
    return this.players.filter((p) => p.connected).length;
  }

  destroy(): void {
    this.clearTimers();
  }

  private system(text: string): void {
    this.emitter.toRoom('chat:message', { kind: 'system', text });
  }

  private shuffledConnectedIds(): string[] {
    const ids = this.players.filter((p) => p.connected).map((p) => p.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    return ids;
  }

  private touch(): void {
    this.emptySince = this.players.some((p) => p.connected)
      ? null
      : Date.now();
  }

  private clearTimers(): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.timer = null;
    this.hintTimer = null;
  }
}
