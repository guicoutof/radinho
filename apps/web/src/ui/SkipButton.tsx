// Botão de pular (seção 9.7 do LLD).
//
// - Quem adicionou a faixa vê "Pular minha música" e pula na hora.
// - Os outros votam; o botão mostra votos e necessários (2/5).

import { useState } from "react";
import { useRadio } from "../store/radio-store.ts";
import { describeError } from "./format.ts";

export function SkipButton() {
  const nowPlaying = useRadio((s) => s.nowPlaying);
  const skip = useRadio((s) => s.skip);
  const listeners = useRadio((s) => s.listeners);
  const me = useRadio((s) => s.me);
  const voteSkip = useRadio((s) => s.voteSkip);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!nowPlaying) return null;
  const mine = nowPlaying.addedBy.sessionId === me?.sessionId;
  const voted = skip?.votedByMe ?? false;
  // Com 0 ouvintes o servidor manda um "infinito"; nesse caso não mostra contagem.
  const showTally = skip !== null && skip.required <= Math.max(1, listeners);

  async function onClick() {
    setBusy(true);
    setError(null);
    try {
      await voteSkip();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  const label = mine ? "Pular minha música" : voted ? "Você votou para pular" : "Votar para pular";

  return (
    <div className="skip">
      <button type="button" className="skip-button" disabled={busy || (!mine && voted)} onClick={() => void onClick()}>
        ⏭ {label}
        {!mine && showTally && (
          <span className="skip-tally">
            {skip.votes}/{skip.required}
          </span>
        )}
      </button>
      {error && (
        <span role="alert" className="error">
          {error}
        </span>
      )}
    </div>
  );
}
