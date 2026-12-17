import { useRadio } from "../store/radio-store.ts";

/**
 * Primeira tela. O clique em "Entrar na rádio" é o gesto do usuário que libera
 * o som no navegador (autoplay).
 */
export function JoinScreen() {
  const nowPlaying = useRadio((s) => s.nowPlaying);
  const listeners = useRadio((s) => s.listeners);
  const connection = useRadio((s) => s.connection);
  const rev = useRadio((s) => s.rev);
  const join = useRadio((s) => s.join);

  return (
    <main className="join">
      <h1>📻 Radinho</h1>
      <p className="muted">Todo mundo ouvindo a mesma música, no mesmo ponto.</p>

      <div className="card join-card">
        {rev < 0 ? (
          <p className="muted">{connection === "open" ? "Carregando…" : "Conectando…"}</p>
        ) : nowPlaying ? (
          <>
            <div className="muted">Tocando agora</div>
            <div className="np-title">{nowPlaying.title}</div>
          </>
        ) : (
          <p className="muted">Silêncio no ar. Entre e coloque a primeira música.</p>
        )}
        <div className="muted">
          {listeners} {listeners === 1 ? "pessoa ouvindo" : "pessoas ouvindo"}
        </div>
      </div>

      <button type="button" className="primary big" onClick={join}>
        Entrar na rádio
      </button>
    </main>
  );
}
