import { FormEvent, useState } from 'react';
import { Game, savedName } from '../useGame';

interface Props {
  game: Game;
  inviteCode: string | null;
}

export function Home({ game, inviteCode }: Props) {
  const [name, setName] = useState(savedName());
  const [code, setCode] = useState(inviteCode ?? '');

  function create(e: FormEvent): void {
    e.preventDefault();
    if (name.trim()) game.createRoom(name.trim());
  }

  function join(): void {
    if (name.trim() && code.trim()) game.joinRoom(code.trim(), name.trim());
  }

  return (
    <div className="home">
      <h1>Draw &amp; Guess</h1>
      <p className="tagline">Рисуй. Угадывай. Побеждай.</p>
      <form className="panel" onSubmit={create}>
        <label>
          Ваше имя
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={24}
            placeholder="Например, Женя"
            autoFocus
          />
        </label>

        {game.error && (
          <p className="error" onClick={game.clearError}>
            {game.error}
          </p>
        )}

        <button className="btn primary" disabled={!name.trim()}>
          Создать комнату
        </button>

        <div className="divider">или войти по коду</div>
        <div className="join-row">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            maxLength={6}
            placeholder="КОД"
            className="code-input"
          />
          <button
            type="button"
            className="btn"
            disabled={!name.trim() || code.trim().length < 6}
            onClick={join}
          >
            Войти
          </button>
        </div>
      </form>
    </div>
  );
}
