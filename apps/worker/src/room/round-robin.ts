// Ordem da fila: rodízio entre pessoas (seção 7.4 do LLD).
//
// A próxima música é a mais antiga da pessoa que está há mais tempo sem tocar
// nada. Quem nunca tocou vem primeiro. Empates ficam com quem tem o pedido
// mais antigo. A fila inteira é a simulação dessa regra até o fim.

export type PendingRef = { id: string; sessionId: string };

/**
 * Ordena os pendentes pelo rodízio.
 *
 * @param pending itens pendentes em ordem de chegada (por `id`, ULID).
 * @param lastStartedAt quando cada sessão teve uma música iniciada pela última
 *   vez (inclui a que está tocando e as puladas). Sessões ausentes nunca tocaram.
 */
export function roundRobin<T extends PendingRef>(pending: readonly T[], lastStartedAt: ReadonlyMap<string, number>): T[] {
  // Fila de cada pessoa, em ordem de chegada.
  const bySession = new Map<string, T[]>();
  for (const item of pending) {
    const list = bySession.get(item.sessionId);
    if (list) list.push(item);
    else bySession.set(item.sessionId, [item]);
  }

  // Na simulação, cada música escolhida "toca" depois de todas as reais.
  const last = new Map<string, number>();
  for (const sessionId of bySession.keys()) last.set(sessionId, lastStartedAt.get(sessionId) ?? -Infinity);
  let virtualClock = Number.MAX_SAFE_INTEGER - pending.length;

  const ordered: T[] = [];
  while (ordered.length < pending.length) {
    let chosen: string | null = null;
    for (const [sessionId, list] of bySession) {
      if (list.length === 0) continue;
      if (chosen === null) {
        chosen = sessionId;
        continue;
      }
      const a = last.get(sessionId)!;
      const b = last.get(chosen)!;
      if (a < b || (a === b && list[0]!.id < bySession.get(chosen)![0]!.id)) chosen = sessionId;
    }
    ordered.push(bySession.get(chosen!)!.shift()!);
    last.set(chosen!, virtualClock++);
  }
  return ordered;
}
