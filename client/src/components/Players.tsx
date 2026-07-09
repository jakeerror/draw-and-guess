import { PlayerView } from '../protocol';

interface Props {
  players: PlayerView[];
  hostId: string;
  drawerId: string | null;
  you: string;
}

export function Players({ players, hostId, drawerId, you }: Props) {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return (
    <div className="players">
      {sorted.map((p) => (
        <div
          key={p.id}
          className={`player ${p.connected ? '' : 'offline'} ${p.hasGuessed ? 'guessed' : ''}`}
        >
          <span className="player-name">
            {p.id === drawerId && '✏️ '}
            {p.name}
            {p.id === you && ' (вы)'}
            {p.id === hostId && ' 👑'}
          </span>
          <span className="player-score">{p.score}</span>
        </div>
      ))}
    </div>
  );
}
