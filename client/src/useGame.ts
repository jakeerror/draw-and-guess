import { useCallback, useEffect, useRef, useState } from 'react';
import { ChatMessage, JoinAck, RoomStateView, Settings, Stroke } from './protocol';
import { socket } from './socket';

// ---------- шина рисования (вне React-стейта: до 20 событий/с) ----------

export type DrawEvent =
  | { type: 'stroke'; stroke: Stroke }
  | { type: 'clear' }
  | { type: 'replay'; strokes: Stroke[] };

type DrawListener = (e: DrawEvent) => void;
const drawListeners = new Set<DrawListener>();
let strokesBuffer: Stroke[] = [];

/** Canvas подписывается на штрихи; при подписке получает replay накопленного */
export function subscribeDraw(fn: DrawListener): () => void {
  drawListeners.add(fn);
  fn({ type: 'replay', strokes: strokesBuffer });
  return () => {
    drawListeners.delete(fn);
  };
}

function pushDraw(e: DrawEvent): void {
  if (e.type === 'stroke') strokesBuffer.push(e.stroke);
  if (e.type === 'clear') strokesBuffer = [];
  if (e.type === 'replay') strokesBuffer = [...e.strokes];
  for (const fn of drawListeners) fn(e);
}

// ---------- сессия для реконнекта ----------

interface Session {
  code: string;
  token: string;
  name: string;
}

const SESSION_KEY = 'dg-session';
const NAME_KEY = 'dg-name';

function readSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function savedName(): string {
  return localStorage.getItem(NAME_KEY) ?? '';
}

// ---------- главный хук ----------

export interface Game {
  state: RoomStateView | null;
  chat: ChatMessage[];
  error: string | null;
  clearError: () => void;
  createRoom: (name: string) => void;
  joinRoom: (code: string, name: string) => void;
  leaveRoom: () => void;
  startGame: () => void;
  restartGame: () => void;
  chooseWord: (word: string, custom?: boolean) => void;
  sendChat: (text: string) => void;
  sendStroke: (stroke: Stroke) => void;
  sendClear: () => void;
  setSettings: (patch: Partial<Settings>) => void;
}

export function useGame(): Game {
  const [state, setState] = useState<RoomStateView | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef<Session | null>(readSession());

  const join = useCallback((code: string, name: string, token?: string) => {
    socket.emit(
      'room:join',
      { code, name, token },
      (ack: JoinAck) => {
        if (!ack.ok || !ack.token || !ack.code) {
          sessionRef.current = null;
          localStorage.removeItem(SESSION_KEY);
          setError(ack.error ?? 'Не удалось войти');
          return;
        }
        const session: Session = { code: ack.code, token: ack.token, name };
        sessionRef.current = session;
        localStorage.setItem(SESSION_KEY, JSON.stringify(session));
        localStorage.setItem(NAME_KEY, name);
        window.location.hash = `#/room/${ack.code}`;
        pushDraw({ type: 'replay', strokes: ack.strokes ?? [] });
      },
    );
  }, []);

  useEffect(() => {
    const onState = (s: RoomStateView) => setState(s);
    const onChat = (m: ChatMessage) =>
      setChat((prev) => [...prev.slice(-199), m]);
    const onStroke = (p: { stroke: Stroke }) =>
      pushDraw({ type: 'stroke', stroke: p.stroke });
    const onClear = () => pushDraw({ type: 'clear' });
    const onConnect = () => {
      // авто-реконнект на своё место после обрыва
      const s = sessionRef.current;
      if (s) join(s.code, s.name, s.token);
    };

    socket.on('room:state', onState);
    socket.on('chat:message', onChat);
    socket.on('draw:stroke', onStroke);
    socket.on('draw:clear', onClear);
    socket.on('connect', onConnect);
    return () => {
      socket.off('room:state', onState);
      socket.off('chat:message', onChat);
      socket.off('draw:stroke', onStroke);
      socket.off('draw:clear', onClear);
      socket.off('connect', onConnect);
    };
  }, [join]);

  const createRoom = useCallback((name: string) => {
    socket.emit('room:create', { name }, (ack: JoinAck) => {
      if (!ack.ok || !ack.token || !ack.code) {
        setError(ack.error ?? 'Не удалось создать комнату');
        return;
      }
      const session: Session = { code: ack.code, token: ack.token, name };
      sessionRef.current = session;
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      localStorage.setItem(NAME_KEY, name);
      window.location.hash = `#/room/${ack.code}`;
      pushDraw({ type: 'clear' });
    });
  }, []);

  const joinRoom = useCallback(
    (code: string, name: string) => {
      const saved = sessionRef.current;
      join(code, name, saved?.code === code.toUpperCase() ? saved.token : undefined);
    },
    [join],
  );

  const leaveRoom = useCallback(() => {
    socket.emit('room:leave');
    sessionRef.current = null;
    localStorage.removeItem(SESSION_KEY);
    window.location.hash = '';
    setState(null);
    setChat([]);
    setError(null);
    pushDraw({ type: 'clear' });
  }, []);

  return {
    state,
    chat,
    error,
    clearError: useCallback(() => setError(null), []),
    createRoom,
    joinRoom,
    leaveRoom,
    startGame: useCallback(() => {
      socket.emit('game:start', {}, (ack: { ok: boolean; error?: string }) => {
        if (!ack.ok && ack.error) setError(ack.error);
      });
    }, []),
    restartGame: useCallback(() => socket.emit('game:restart'), []),
    chooseWord: useCallback(
      (word: string, custom = false) =>
        socket.emit('word:choose', { word, custom }),
      [],
    ),
    sendChat: useCallback(
      (text: string) => socket.emit('chat:message', { text }),
      [],
    ),
    // Художник видит линию сразу (Canvas рисует локально при движении мыши),
    // а в буфер повтора штрих попадает через эхо сервера — без дублей.
    sendStroke: useCallback((stroke: Stroke) => {
      socket.emit('draw:stroke', { stroke });
    }, []),
    sendClear: useCallback(() => socket.emit('draw:clear'), []),
    setSettings: useCallback(
      (patch: Partial<Settings>) => socket.emit('room:settings', patch),
      [],
    ),
  };
}
