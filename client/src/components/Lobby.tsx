import { useState } from 'react';
import { RoomStateView, Settings } from '../protocol';
import { Players } from './Players';

interface Props {
  state: RoomStateView;
  onStart: () => void;
  onSettings: (patch: Partial<Settings>) => void;
  onLeave: () => void;
}

export function Lobby({ state, onStart, onSettings, onLeave }: Props) {
  const [copied, setCopied] = useState(false);
  const isHost = state.you === state.hostId;
  const link = `${window.location.origin}${window.location.pathname}#/room/${state.code}`;

  function copy(): void {
    void navigator.clipboard.writeText(link).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className="panel lobby">
      <h2>
        Комната <span className="code">{state.code}</span>
      </h2>
      <div className="invite">
        <input readOnly value={link} onFocus={(e) => e.target.select()} />
        <button className="btn small" onClick={copy}>
          {copied ? '✓ Скопировано' : 'Копировать'}
        </button>
      </div>

      <h3>Игроки ({state.players.length})</h3>
      <Players
        players={state.players}
        hostId={state.hostId}
        drawerId={null}
        you={state.you}
      />

      <h3>Настройки</h3>
      <div className="settings">
        <label>
          Раундов
          <select
            disabled={!isHost}
            value={state.settings.totalRounds}
            onChange={(e) => onSettings({ totalRounds: Number(e.target.value) })}
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Время на рисунок
          <select
            disabled={!isHost}
            value={state.settings.drawSeconds}
            onChange={(e) => onSettings({ drawSeconds: Number(e.target.value) })}
          >
            {[45, 60, 75, 90, 120].map((n) => (
              <option key={n} value={n}>{n} с</option>
            ))}
          </select>
        </label>
      </div>

      {isHost ? (
        <button
          className="btn primary"
          onClick={onStart}
          disabled={state.players.filter((p) => p.connected).length < 2}
        >
          {state.players.filter((p) => p.connected).length < 2
            ? 'Нужен ещё хотя бы один игрок…'
            : 'Начать игру'}
        </button>
      ) : (
        <p className="hint">Ждём, когда хост начнёт игру…</p>
      )}

      <button className="btn small leave" onClick={onLeave}>
        ← Выйти из комнаты
      </button>
    </div>
  );
}
