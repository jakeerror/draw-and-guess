import { useEffect, useState } from 'react';

function remaining(endsAt: number | null): number {
  return endsAt ? Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)) : 0;
}

export function Timer({ endsAt }: { endsAt: number | null }) {
  const [left, setLeft] = useState(() => remaining(endsAt));

  useEffect(() => {
    setLeft(remaining(endsAt));
    if (!endsAt) return;
    const id = setInterval(() => setLeft(remaining(endsAt)), 250);
    return () => clearInterval(id);
  }, [endsAt]);

  if (!endsAt) return null;
  return <span className={`timer ${left <= 10 ? 'timer-low' : ''}`}>⏱ {left}</span>;
}
