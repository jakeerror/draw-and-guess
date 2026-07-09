import { useEffect, useRef, useState } from 'react';
import { CANVAS_H, CANVAS_W, Stroke } from '../protocol';
import { subscribeDraw } from '../useGame';

const COLORS = [
  '#1f2428', '#e53935', '#fb8c00', '#fdd835', '#43a047',
  '#1e88e5', '#8e24aa', '#6d4c41', '#ffffff',
];
const SIZES = [4, 10, 22];
const FLUSH_MS = 50;

function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke): void {
  // ластик: прозрачные пиксели поверх — сквозь них виден белый фон холста
  if (s.c === 'erase') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = '#000';
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = s.c;
  }
  ctx.lineWidth = s.w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(s.p[0], s.p[1]);
  if (s.p.length === 2) ctx.lineTo(s.p[0] + 0.1, s.p[1]); // точка
  for (let i = 2; i < s.p.length; i += 2) ctx.lineTo(s.p[i], s.p[i + 1]);
  ctx.stroke();
}

interface Props {
  canDraw: boolean;
  onStroke: (s: Stroke) => void;
  onClear: () => void;
}

export function Canvas({ canDraw, onStroke, onClear }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [tool, setTool] = useState<'brush' | 'eraser'>('brush');
  // «цвет» уходящего штриха: у ластика это спец-значение erase
  const strokeColor = tool === 'eraser' ? 'erase' : color;
  // ластику даём фору по толщине — тонким стирать мучительно
  const strokeWidth = tool === 'eraser' ? size * 2 : size;
  // Текущий штрих: точки, сколько уже отправлено, таймер батчинга
  const strokeRef = useRef<{ p: number[]; sent: number } | null>(null);
  const toolsRef = useRef({ color: strokeColor, size: strokeWidth, onStroke });
  toolsRef.current = { color: strokeColor, size: strokeWidth, onStroke };

  useEffect(
    () =>
      subscribeDraw((e) => {
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx) return;
        if (e.type === 'clear') ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
        if (e.type === 'stroke') drawStroke(ctx, e.stroke);
        if (e.type === 'replay') {
          ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
          for (const s of e.strokes) drawStroke(ctx, s);
        }
      }),
    [],
  );

  useEffect(() => {
    if (!canDraw) return;
    const flusher = setInterval(() => flush(), FLUSH_MS);
    return () => {
      clearInterval(flusher);
      strokeRef.current = null;
    };
  }, [canDraw]);

  function pos(e: React.PointerEvent): [number, number] {
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
    const y = ((e.clientY - rect.top) / rect.height) * CANVAS_H;
    return [
      Math.max(0, Math.min(CANVAS_W, Math.round(x))),
      Math.max(0, Math.min(CANVAS_H, Math.round(y))),
    ];
  }

  /** Отправляем накопленный кусок штриха (с нахлёстом в одну точку — линия непрерывна) */
  function flush(): void {
    const s = strokeRef.current;
    if (!s || s.p.length <= s.sent) return;
    const start = Math.max(0, s.sent - 2);
    const { color: c, size: w, onStroke: send } = toolsRef.current;
    send({ c, w, p: s.p.slice(start) });
    s.sent = s.p.length;
  }

  function down(e: React.PointerEvent): void {
    if (!canDraw) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = pos(e);
    strokeRef.current = { p: [x, y], sent: 0 };
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) drawStroke(ctx, { c: strokeColor, w: strokeWidth, p: [x, y] });
  }

  function move(e: React.PointerEvent): void {
    const s = strokeRef.current;
    if (!canDraw || !s) return;
    const [x, y] = pos(e);
    const px = s.p[s.p.length - 2];
    const py = s.p[s.p.length - 1];
    if (px === x && py === y) return;
    s.p.push(x, y);
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) drawStroke(ctx, { c: strokeColor, w: strokeWidth, p: [px, py, x, y] });
  }

  function up(): void {
    if (!strokeRef.current) return;
    flush();
    strokeRef.current = null;
  }

  return (
    <div className="canvas-box">
      <canvas
        ref={canvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
        className={canDraw ? 'canvas drawing' : 'canvas'}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      />
      {canDraw && (
        <div className="toolbar">
          {COLORS.map((c) => (
            <button
              key={c}
              className={`swatch ${tool === 'brush' && c === color ? 'active' : ''}`}
              style={{ background: c }}
              onClick={() => {
                setColor(c);
                setTool('brush');
              }}
              aria-label={`Цвет ${c}`}
            />
          ))}
          <button
            className={`btn small ${tool === 'eraser' ? 'tool-active' : ''}`}
            onClick={() => setTool(tool === 'eraser' ? 'brush' : 'eraser')}
            title="Ластик"
          >
            🧽 Ластик
          </button>
          <span className="toolbar-sep" />
          {SIZES.map((s) => (
            <button
              key={s}
              className={`brush ${s === size ? 'active' : ''}`}
              onClick={() => setSize(s)}
            >
              <span style={{ width: s / 1.6, height: s / 1.6 }} />
            </button>
          ))}
          <span className="toolbar-sep" />
          <button className="btn small" onClick={onClear}>
            Очистить
          </button>
        </div>
      )}
    </div>
  );
}
