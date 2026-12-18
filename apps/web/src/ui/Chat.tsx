// Chat da rádio (seção 9.7 do LLD).
//
// - Mensagens chegam pelo WebSocket (`chat.message`) e as últimas 50 vêm no snapshot.
// - O envio também vai pelo WebSocket (`chat.send`). Se o servidor recusar
//   (`chat.error`), o texto volta para o campo.
// - A lista desce sozinha quando chega mensagem, a menos que a pessoa tenha
//   subido para ler as antigas.
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { CHAT_MAX_LENGTH, type ChatMessage } from "@radinho/shared";
import { useRadio } from "../store/radio-store.ts";
import { colorFor } from "./format.ts";

/** Distância do fim da lista, em px, em que ainda vale descer sozinho. */
const STICK_TO_BOTTOM_PX = 80;

const TIME = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

export function Chat() {
  const messages = useRadio((s) => s.chat);
  const me = useRadio((s) => s.me);
  const error = useRadio((s) => s.chatError);
  const sendChat = useRadio((s) => s.sendChat);
  const clearChatError = useRadio((s) => s.clearChatError);
  const connection = useRadio((s) => s.connection);

  const [text, setText] = useState("");
  const lastSent = useRef<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const atBottom = useRef(true);

  // Ao abrir, começa no fim.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, []);

  // Mensagem nova: desce se a pessoa já estava no fim ou se a mensagem é dela.
  const last = messages[messages.length - 1];
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !last) return;
    if (atBottom.current || last.sessionId === me?.sessionId) list.scrollTop = list.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando chega uma mensagem nova
  }, [last?.id]);

  // Envio recusado pelo servidor: devolve o texto ao campo, se ele estiver vazio.
  useEffect(() => {
    if (error && lastSent.current !== null) {
      const restored = lastSent.current;
      setText((current) => (current === "" ? restored : current));
      lastSent.current = null;
    }
  }, [error]);

  function onScroll() {
    const list = listRef.current;
    if (list) atBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < STICK_TO_BOTTOM_PX;
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    if (sendChat(value)) {
      lastSent.current = value;
      setText("");
    }
  }

  return (
    <section className="card chat" aria-label="Chat">
      <h2>Chat</h2>
      <ol className="chat-messages" ref={listRef} onScroll={onScroll} aria-live="polite">
        {messages.length === 0 && <li className="muted chat-empty">Nenhuma mensagem ainda.</li>}
        {messages.map((m) => (
          <ChatLine key={m.id} message={m} mine={m.sessionId === me?.sessionId} />
        ))}
      </ol>
      <form className="row" onSubmit={onSubmit}>
        <input
          value={text}
          maxLength={CHAT_MAX_LENGTH}
          placeholder="Escreva uma mensagem"
          aria-label="Mensagem"
          onChange={(e) => {
            setText(e.target.value);
            if (error) clearChatError();
          }}
        />
        <button type="submit" className="primary" disabled={!text.trim() || connection !== "open"}>
          Enviar
        </button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}

function ChatLine({ message, mine }: { message: ChatMessage; mine: boolean }) {
  return (
    <li className={mine ? "chat-line mine" : "chat-line"}>
      <span className="chat-meta">
        <span className="chat-name" style={{ color: colorFor(message.sessionId) }}>
          {message.nickname}
        </span>
        <time className="muted" dateTime={new Date(message.sentAt).toISOString()}>
          {TIME.format(message.sentAt)}
        </time>
      </span>
      <span className="chat-text">{message.text}</span>
    </li>
  );
}
