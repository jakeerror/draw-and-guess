import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { GameRoom, Player, RoomEmitter } from './game-room';
import { JoinAck, Settings, Stroke } from './protocol';
import { RoomsService } from './rooms.service';

interface SocketData {
  code?: string;
  playerId?: string;
  buckets?: Record<string, { count: number; windowStart: number }>;
}

const MAX_NAME = 24;
const MAX_CHAT = 120;
const MAX_STROKE_POINTS = 400; // 200 точек (x,y)

@WebSocketGateway({ cors: { origin: true } })
export class GameGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  constructor(private readonly rooms: RoomsService) {}

  // ---------- вход в комнату ----------

  @SubscribeMessage('room:create')
  onCreate(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { name?: string },
  ): JoinAck {
    if (!this.allow(client, 'join', 5, 10_000)) return { ok: false, error: 'Слишком часто' };
    const name = this.cleanName(body?.name);
    if (!name) return { ok: false, error: 'Введите имя' };
    const room = this.rooms.create((code) => this.makeEmitter(code));
    const res = room.join(name);
    if ('error' in res) return { ok: false, error: res.error };
    this.attach(client, room, res.player);
    return {
      ok: true,
      code: room.code,
      playerId: res.player.id,
      token: res.player.token,
      strokes: [],
    };
  }

  @SubscribeMessage('room:join')
  onJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { code?: string; name?: string; token?: string },
  ): JoinAck {
    if (!this.allow(client, 'join', 5, 10_000)) return { ok: false, error: 'Слишком часто' };
    const room = this.rooms.get(String(body?.code ?? ''));
    if (!room) return { ok: false, error: 'Комната не найдена' };
    const name = this.cleanName(body?.name);
    const token = typeof body?.token === 'string' ? body.token : undefined;
    if (!name && !token) return { ok: false, error: 'Введите имя' };
    const res = room.join(name || 'Игрок', token);
    if ('error' in res) return { ok: false, error: res.error };
    this.attach(client, room, res.player);
    return {
      ok: true,
      code: room.code,
      playerId: res.player.id,
      token: res.player.token,
      strokes: [...room.strokes],
    };
  }

  @SubscribeMessage('room:leave')
  onLeave(@ConnectedSocket() client: Socket): void {
    const ctx = this.roomOf(client);
    if (!ctx) return;
    const data = this.dataOf(client);
    // сначала выходим из socket.io-комнаты, чтобы ушедшему не пришёл syncState
    client.leave(ctx.room.code);
    data.code = undefined;
    data.playerId = undefined;
    ctx.room.leave(ctx.playerId);
  }

  handleDisconnect(client: Socket): void {
    const { code, playerId } = this.dataOf(client);
    if (!code || !playerId) return;
    this.rooms.get(code)?.disconnect(playerId);
  }

  // ---------- игровые события ----------

  @SubscribeMessage('room:settings')
  onSettings(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: Partial<Settings>,
  ): void {
    const ctx = this.roomOf(client);
    if (!ctx) return;
    ctx.room.setSettings(ctx.playerId, {
      totalRounds: Number(body?.totalRounds),
      drawSeconds: Number(body?.drawSeconds),
    });
  }

  @SubscribeMessage('game:start')
  onStart(@ConnectedSocket() client: Socket): { ok: boolean; error?: string } {
    const ctx = this.roomOf(client);
    if (!ctx) return { ok: false, error: 'Вы не в комнате' };
    const error = ctx.room.start(ctx.playerId);
    return error ? { ok: false, error } : { ok: true };
  }

  @SubscribeMessage('game:restart')
  onRestart(@ConnectedSocket() client: Socket): void {
    const ctx = this.roomOf(client);
    ctx?.room.restart(ctx.playerId);
  }

  @SubscribeMessage('word:choose')
  onChooseWord(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { word?: string; custom?: boolean },
  ): void {
    const ctx = this.roomOf(client);
    if (!ctx || typeof body?.word !== 'string') return;
    ctx.room.chooseWord(ctx.playerId, body.word.slice(0, 40), body.custom === true);
  }

  @SubscribeMessage('draw:stroke')
  onStroke(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { stroke?: Stroke },
  ): void {
    if (!this.allow(client, 'stroke', 40, 1000)) return;
    const ctx = this.roomOf(client);
    const stroke = this.validStroke(body?.stroke);
    if (!ctx || !stroke) return;
    ctx.room.addStroke(ctx.playerId, stroke);
  }

  @SubscribeMessage('draw:clear')
  onClear(@ConnectedSocket() client: Socket): void {
    const ctx = this.roomOf(client);
    ctx?.room.clearCanvas(ctx.playerId);
  }

  @SubscribeMessage('chat:message')
  onChat(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { text?: string },
  ): void {
    if (!this.allow(client, 'chat', 5, 1000)) return;
    const ctx = this.roomOf(client);
    if (!ctx || typeof body?.text !== 'string') return;
    ctx.room.guess(ctx.playerId, body.text.slice(0, MAX_CHAT));
  }

  // ---------- инфраструктура ----------

  private makeEmitter(code: string): RoomEmitter {
    return {
      toRoom: (event, payload) => this.server.to(code).emit(event, payload),
      toPlayer: (playerId, event, payload) => {
        const socket = this.socketOf(code, playerId);
        socket?.emit(event, payload);
      },
      syncState: () => {
        const room = this.rooms.get(code);
        if (!room) return;
        for (const socket of this.socketsIn(code)) {
          const playerId = this.dataOf(socket).playerId;
          if (playerId) socket.emit('room:state', room.stateFor(playerId));
        }
      },
    };
  }

  private attach(client: Socket, room: GameRoom, player: Player): void {
    const data = this.dataOf(client);
    data.code = room.code;
    data.playerId = player.id;
    client.join(room.code);
    // syncState разошлёт state и новичку, и остальным (обновился список игроков)
    this.makeEmitter(room.code).syncState();
  }

  private roomOf(client: Socket): { room: GameRoom; playerId: string } | null {
    const { code, playerId } = this.dataOf(client);
    if (!code || !playerId) return null;
    const room = this.rooms.get(code);
    return room ? { room, playerId } : null;
  }

  private socketsIn(code: string): Socket[] {
    const ids = this.server.sockets.adapter.rooms.get(code);
    if (!ids) return [];
    const out: Socket[] = [];
    for (const id of ids) {
      const socket = this.server.sockets.sockets.get(id);
      if (socket) out.push(socket);
    }
    return out;
  }

  private socketOf(code: string, playerId: string): Socket | undefined {
    return this.socketsIn(code).find(
      (s) => this.dataOf(s).playerId === playerId,
    );
  }

  private dataOf(client: Socket): SocketData {
    return client.data as SocketData;
  }

  /** Простой rate limit: не более limit событий за окно windowMs */
  private allow(
    client: Socket,
    kind: string,
    limit: number,
    windowMs: number,
  ): boolean {
    const data = this.dataOf(client);
    data.buckets ??= {};
    const now = Date.now();
    const bucket = (data.buckets[kind] ??= { count: 0, windowStart: now });
    if (now - bucket.windowStart > windowMs) {
      bucket.count = 0;
      bucket.windowStart = now;
    }
    bucket.count += 1;
    return bucket.count <= limit;
  }

  private cleanName(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  }

  private validStroke(raw: unknown): Stroke | null {
    if (!raw || typeof raw !== 'object') return null;
    const s = raw as Partial<Stroke>;
    if (typeof s.c !== 'string' || s.c.length > 20) return null;
    if (typeof s.w !== 'number' || s.w < 1 || s.w > 40) return null;
    if (
      !Array.isArray(s.p) ||
      s.p.length < 2 ||
      s.p.length > MAX_STROKE_POINTS ||
      s.p.length % 2 !== 0 ||
      !s.p.every((n) => typeof n === 'number' && Number.isFinite(n))
    ) {
      return null;
    }
    return { c: s.c, w: s.w, p: s.p.map((n) => Math.round(n)) };
  }
}
