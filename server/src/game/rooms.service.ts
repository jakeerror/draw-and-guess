import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { GameRoom, RoomEmitter } from './game-room';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // без похожих I/L/O/0/1
const CODE_LENGTH = 6;
const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000;

@Injectable()
export class RoomsService implements OnModuleDestroy {
  private readonly rooms = new Map<string, GameRoom>();
  private readonly gc = setInterval(() => this.sweep(), 60_000);

  create(makeEmitter: (code: string) => RoomEmitter): GameRoom {
    let code: string;
    do {
      code = Array.from(
        { length: CODE_LENGTH },
        () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)],
      ).join('');
    } while (this.rooms.has(code));
    const room = new GameRoom(code, makeEmitter(code));
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): GameRoom | undefined {
    return this.rooms.get(code.toUpperCase().trim());
  }

  /** Удаляем комнаты, где все офлайн дольше TTL */
  private sweep(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      if (room.emptySince !== null && now - room.emptySince > EMPTY_ROOM_TTL_MS) {
        room.destroy();
        this.rooms.delete(code);
      }
    }
  }

  onModuleDestroy(): void {
    clearInterval(this.gc);
    for (const room of this.rooms.values()) room.destroy();
    this.rooms.clear();
  }
}
