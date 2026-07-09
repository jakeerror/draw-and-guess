import { FormEvent, useEffect, useRef, useState } from 'react';
import { ChatMessage } from '../protocol';

interface Props {
  messages: ChatMessage[];
  disabled: boolean;
  placeholder: string;
  onSend: (text: string) => void;
}

export function Chat({ messages, disabled, placeholder, onSend }: Props) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function submit(e: FormEvent): void {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    onSend(t);
    setText('');
  }

  return (
    <div className="chat">
      <div className="chat-list" ref={listRef}>
        {messages.map((m, i) => (
          <div key={i} className={`msg msg-${m.kind}`}>
            {m.kind === 'chat' && <b>{m.name}: </b>}
            {m.text}
          </div>
        ))}
      </div>
      <form className="chat-form" onSubmit={submit}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={120}
          placeholder={placeholder}
          disabled={disabled}
        />
        <button className="btn small" disabled={disabled || !text.trim()}>
          ➤
        </button>
      </form>
    </div>
  );
}
