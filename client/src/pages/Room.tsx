import { FormEvent, useState } from 'react';
import { RoomStateView } from '../protocol';
import { Game } from '../useGame';
import { Canvas } from '../components/Canvas';
import { Chat } from '../components/Chat';
import { Lobby } from '../components/Lobby';
import { Players } from '../components/Players';
import { Timer } from '../components/Timer';

function drawerName(state: RoomStateView): string {
  return state.players.find((p) => p.id === state.drawerId)?.name ?? '…';
}

const CUSTOM_WORD_RE = /^[а-яёa-z][а-яёa-z -]{0,28}[а-яёa-z]$/i;

/** Оверлей выбора слова: три варианта или своё */
function WordChoice({
  options,
  onChoose,
}: {
  options: string[];
  onChoose: (word: string, custom?: boolean) => void;
}) {
  const [custom, setCustom] = useState('');
  const valid = CUSTOM_WORD_RE.test(custom.trim().replace(/\s+/g, ' '));

  function submit(e: FormEvent): void {
    e.preventDefault();
    if (valid) onChoose(custom, true);
  }

  return (
    <div className="overlay">
      <div className="panel">
        <h3>Выберите слово</h3>
        <div className="word-options">
          {options.map((w) => (
            <button key={w} className="btn" onClick={() => onChoose(w)}>
              {w}
            </button>
          ))}
        </div>
        <form className="custom-word" onSubmit={submit}>
          <input
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            maxLength={30}
            placeholder="…или загадайте своё"
          />
          <button className="btn small" disabled={!valid}>
            Рисовать
          </button>
        </form>
      </div>
    </div>
  );
}

export function Room({ game }: { game: Game }) {
  const state = game.state!;
  const isDrawer = state.you === state.drawerId;
  const isHost = state.you === state.hostId;

  if (state.phase === 'lobby') {
    return (
      <Lobby
        state={state}
        onStart={game.startGame}
        onSettings={game.setSettings}
        onLeave={game.leaveRoom}
      />
    );
  }

  const me = state.players.find((p) => p.id === state.you);
  const chatDisabled = state.phase === 'drawing' && isDrawer;

  return (
    <div className="game">
      <header className="topbar">
        <span className="code">{state.code}</span>
        <span>
          Раунд {state.round}/{state.totalRounds}
        </span>
        <span className="word">
          {state.phase === 'drawing' && isDrawer && (
            <>Рисуйте: <b>{state.word}</b></>
          )}
          {state.phase === 'drawing' && !isDrawer && (
            <b className="mask">{state.word}</b>
          )}
          {state.phase === 'choosing' && `${drawerName(state)} выбирает слово…`}
          {state.phase === 'roundEnd' && (
            <>Слово: <b>{state.word}</b></>
          )}
          {state.phase === 'gameEnd' && 'Игра окончена'}
        </span>
        <Timer endsAt={state.phaseEndsAt} />
        <button className="btn small" onClick={game.leaveRoom} title="Выйти из комнаты">
          Выйти
        </button>
      </header>

      <div className="layout">
        <aside className="side">
          <Players
            players={state.players}
            hostId={state.hostId}
            drawerId={state.drawerId}
            you={state.you}
          />
        </aside>

        <main className="center">
          <Canvas
            canDraw={state.phase === 'drawing' && isDrawer}
            onStroke={game.sendStroke}
            onClear={game.sendClear}
          />

          {state.phase === 'choosing' && isDrawer && state.wordOptions && (
            <WordChoice options={state.wordOptions} onChoose={game.chooseWord} />
          )}

          {state.phase === 'choosing' && !isDrawer && (
            <div className="overlay">
              <div className="panel">
                <h3>✏️ {drawerName(state)} выбирает слово…</h3>
              </div>
            </div>
          )}

          {state.phase === 'gameEnd' && (
            <div className="overlay">
              <div className="panel">
                <h3>🏆 Итоги</h3>
                <ol className="standings">
                  {[...state.players]
                    .sort((a, b) => b.score - a.score)
                    .map((p) => (
                      <li key={p.id}>
                        {p.name} — <b>{p.score}</b>
                      </li>
                    ))}
                </ol>
                {isHost && (
                  <button className="btn primary" onClick={game.restartGame}>
                    Играть снова
                  </button>
                )}
              </div>
            </div>
          )}
        </main>

        <aside className="side">
          <Chat
            messages={game.chat}
            disabled={chatDisabled}
            placeholder={
              chatDisabled
                ? 'Художник не подсказывает 🙂'
                : me?.hasGuessed
                  ? 'Вы угадали! Можно болтать'
                  : 'Ваша догадка…'
            }
            onSend={game.sendChat}
          />
        </aside>
      </div>
    </div>
  );
}
