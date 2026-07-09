import { useEffect, useState } from 'react';
import { Home } from './pages/Home';
import { Room } from './pages/Room';
import { useGame } from './useGame';

function codeFromHash(): string | null {
  const m = window.location.hash.match(/^#\/room\/([A-Za-z0-9]{4,8})$/);
  return m ? m[1].toUpperCase() : null;
}

export default function App() {
  const game = useGame();
  const [inviteCode, setInviteCode] = useState(codeFromHash());

  useEffect(() => {
    const onHash = () => setInviteCode(codeFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (!game.state) return <Home game={game} inviteCode={inviteCode} />;
  return <Room game={game} />;
}
