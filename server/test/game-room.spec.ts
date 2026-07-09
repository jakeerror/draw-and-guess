import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHOOSE_MS,
  GameRoom,
  Player,
  ROUND_END_MS,
  RoomEmitter,
} from '../src/game/game-room';

interface Emitted {
  target: string;
  event: string;
  payload: unknown;
}

function makeRoom() {
  const events: Emitted[] = [];
  const emitter: RoomEmitter = {
    toRoom: (event, payload) => events.push({ target: 'room', event, payload }),
    toPlayer: (playerId, event, payload) =>
      events.push({ target: playerId, event, payload }),
    syncState: () => {},
  };
  const room = new GameRoom('TEST42', emitter);
  return { room, events };
}

function addPlayer(room: GameRoom, name: string): Player {
  const res = room.join(name);
  if ('error' in res) throw new Error(res.error);
  return res.player;
}

function guesserOf(room: GameRoom, players: Player[]): Player {
  return players.find((p) => p.id !== room.drawerId)!;
}

function chats(events: Emitted[]) {
  return events.filter((e) => e.event === 'chat:message');
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('старт игры', () => {
  it('не стартует без второго игрока и не от хоста', () => {
    const { room } = makeRoom();
    const host = addPlayer(room, 'Аня');
    expect(room.start(host.id)).toMatch(/минимум 2/);
    const guest = addPlayer(room, 'Боря');
    expect(room.start(guest.id)).toMatch(/хост/);
    expect(room.start(host.id)).toBeNull();
    expect(room.phase).toBe('choosing');
    expect(room.wordOptions).toHaveLength(3);
  });
});

describe('проекции состояния', () => {
  it('варианты слов видит только художник, слово маскируется для угадывающих', () => {
    const { room } = makeRoom();
    const players = [addPlayer(room, 'Аня'), addPlayer(room, 'Боря')];
    room.start(players[0].id);
    const drawer = room.drawerId!;
    const guesser = guesserOf(room, players);

    expect(room.stateFor(drawer).wordOptions).toHaveLength(3);
    expect(room.stateFor(guesser.id).wordOptions).toBeNull();

    room.chooseWord(drawer, room.wordOptions[0]);
    expect(room.phase).toBe('drawing');
    expect(room.stateFor(drawer).word).toBe(room.word);
    expect(room.stateFor(guesser.id).word).toContain('_');
    expect(room.stateFor(guesser.id).word).not.toBe(room.word);
  });
});

describe('угадывание', () => {
  it('верная догадка даёт очки и завершает ход, когда угадали все', () => {
    const { room, events } = makeRoom();
    const players = [addPlayer(room, 'Аня'), addPlayer(room, 'Боря')];
    room.start(players[0].id);
    const drawer = players.find((p) => p.id === room.drawerId)!;
    const guesser = guesserOf(room, players);
    room.chooseWord(drawer.id, room.wordOptions[0]);

    room.guess(guesser.id, 'неправильный ответ');
    expect(chats(events).at(-1)?.payload).toMatchObject({
      kind: 'chat',
      text: 'неправильный ответ',
    });

    room.guess(guesser.id, room.word!.toUpperCase());
    // 100 + все 75 оставшихся секунд (время заморожено фейковыми таймерами)
    expect(guesser.score).toBe(175);
    expect(drawer.score).toBe(30);
    expect(room.phase).toBe('roundEnd'); // единственный угадывающий угадал

    vi.advanceTimersByTime(ROUND_END_MS);
    expect(room.phase).toBe('choosing');
    expect(room.drawerId).toBe(guesser.id); // очередь перешла ко второму
  });

  it('догадка со словом внутри не транслируется в чат', () => {
    const { room, events } = makeRoom();
    const players = [addPlayer(room, 'Аня'), addPlayer(room, 'Боря')];
    room.start(players[0].id);
    const guesser = guesserOf(room, players);
    room.chooseWord(room.drawerId!, room.wordOptions[0]);

    const before = chats(events).length;
    room.guess(guesser.id, `может быть ${room.word} нарисован?`);
    const after = chats(events).filter((e) => e.target === 'room').length;
    // «угадал» не засчитан (не точное совпадение) и в чат не ушло
    expect(after).toBe(before);
    expect(guesser.hasGuessed).toBe(false);
  });

  it('художник не может писать в чат во время рисования', () => {
    const { room, events } = makeRoom();
    const players = [addPlayer(room, 'Аня'), addPlayer(room, 'Боря')];
    room.start(players[0].id);
    room.chooseWord(room.drawerId!, room.wordOptions[0]);

    const before = chats(events).length;
    room.guess(room.drawerId!, 'это слон, если что');
    expect(chats(events).length).toBe(before);
  });
});

describe('своё слово', () => {
  it('художник может загадать собственное слово', () => {
    const { room } = makeRoom();
    const players = [addPlayer(room, 'Аня'), addPlayer(room, 'Боря')];
    room.start(players[0].id);
    room.chooseWord(room.drawerId!, '  Полярное  Сияние ', true);
    expect(room.phase).toBe('drawing');
    expect(room.word).toBe('полярное сияние');
    expect(room.stateFor(guesserOf(room, players).id).word).toContain('_');
  });

  it('мусор вместо слова отклоняется, фаза не меняется', () => {
    const { room } = makeRoom();
    const players = [addPlayer(room, 'Аня'), addPlayer(room, 'Боря')];
    room.start(players[0].id);
    for (const bad of ['x', '123', 'сл0во', 'слово!!!', '   ', 'а'.repeat(40)]) {
      room.chooseWord(room.drawerId!, bad, true);
      expect(room.phase).toBe('choosing');
    }
    // а слово не из предложенных вариантов без флага custom — тоже
    room.chooseWord(room.drawerId!, 'квантовый компьютер');
    expect(room.phase).toBe('choosing');
  });
});

describe('таймауты', () => {
  it('слово выбирается автоматически, если художник молчит', () => {
    const { room } = makeRoom();
    const players = [addPlayer(room, 'Аня'), addPlayer(room, 'Боря')];
    room.start(players[0].id);
    const options = [...room.wordOptions];

    vi.advanceTimersByTime(CHOOSE_MS);
    expect(room.phase).toBe('drawing');
    expect(options).toContain(room.word);
  });

  it('ход заканчивается по таймеру рисования', () => {
    const { room } = makeRoom();
    const players = [addPlayer(room, 'Аня'), addPlayer(room, 'Боря')];
    room.start(players[0].id);
    room.chooseWord(room.drawerId!, room.wordOptions[0]);

    vi.advanceTimersByTime(room.settings.drawSeconds * 1000);
    expect(room.phase).toBe('roundEnd');
  });
});

describe('полная партия', () => {
  it('2 игрока x 3 раунда = 6 ходов, затем gameEnd', () => {
    const { room } = makeRoom();
    const players = [addPlayer(room, 'Аня'), addPlayer(room, 'Боря')];
    room.start(players[0].id);

    let turns = 0;
    while (room.phase !== 'gameEnd' && turns < 20) {
      expect(room.phase).toBe('choosing');
      room.chooseWord(room.drawerId!, room.wordOptions[0]);
      room.guess(guesserOf(room, players).id, room.word!);
      turns += 1;
      vi.advanceTimersByTime(ROUND_END_MS);
    }
    expect(turns).toBe(6);
    expect(room.phase).toBe('gameEnd');
    expect(players[0].score + players[1].score).toBeGreaterThan(0);
  });
});

describe('реконнект', () => {
  it('игрок возвращается по токену со своим счётом', () => {
    const { room } = makeRoom();
    const players = [
      addPlayer(room, 'Аня'),
      addPlayer(room, 'Боря'),
      addPlayer(room, 'Вера'),
    ];
    room.start(players[0].id);
    room.chooseWord(room.drawerId!, room.wordOptions[0]);
    const guesser = guesserOf(room, players);
    room.guess(guesser.id, room.word!);
    const score = guesser.score;
    expect(score).toBeGreaterThan(0);

    room.disconnect(guesser.id);
    expect(room.players.find((p) => p.id === guesser.id)?.connected).toBe(false);

    const back = room.join('другое имя', guesser.token);
    expect('player' in back && back.player.id).toBe(guesser.id);
    expect('player' in back && back.player.score).toBe(score);
  });

  it('явный выход удаляет игрока и передаёт хоста', () => {
    const { room } = makeRoom();
    const players = [
      addPlayer(room, 'Аня'),
      addPlayer(room, 'Боря'),
      addPlayer(room, 'Вера'),
    ];
    room.leave(players[0].id); // хост уходит из лобби
    expect(room.players.map((p) => p.name)).toEqual(['Боря', 'Вера']);
    expect(room.hostId).toBe(players[1].id);
  });

  it('выход художника через leave пропускает ход', () => {
    const { room } = makeRoom();
    const players = [
      addPlayer(room, 'Аня'),
      addPlayer(room, 'Боря'),
      addPlayer(room, 'Вера'),
    ];
    room.start(players[0].id);
    room.chooseWord(room.drawerId!, room.wordOptions[0]);
    room.leave(room.drawerId!);
    expect(room.phase).toBe('roundEnd');
    expect(room.players).toHaveLength(2);
  });

  it('выход художника пропускает ход', () => {
    const { room } = makeRoom();
    const players = [
      addPlayer(room, 'Аня'),
      addPlayer(room, 'Боря'),
      addPlayer(room, 'Вера'),
    ];
    room.start(players[0].id);
    room.chooseWord(room.drawerId!, room.wordOptions[0]);

    room.disconnect(room.drawerId!);
    expect(room.phase).toBe('roundEnd');
  });
});
