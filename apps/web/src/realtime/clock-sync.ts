// Estimativa da diferença entre o relógio do navegador e o do servidor
// (seção 9.3 do LLD), no estilo NTP:
//
//   offset = serverTime - (t0 + t1) / 2      rtt = t1 - t0
//
// Guarda as últimas 8 amostras, descarta as de maior RTT e usa a mediana das
// restantes. Amostras com RTT alto têm mais chance de assimetria de rede.
//
// Usa Date.now() nas duas pontas e em serverNow(). O performance.now() para
// de contar quando o sistema suspende em alguns navegadores, o que deixaria o
// offset errado na volta de uma tela bloqueada.

export const MAX_SAMPLES = 8;
export const DISCARD_HIGHEST_RTT = 3;

export type Sample = { offset: number; rtt: number };

export function sampleFromPong(t0: number, serverTime: number, t1: number): Sample | null {
  const rtt = t1 - t0;
  if (!Number.isFinite(rtt) || rtt < 0) return null;
  return { offset: serverTime - (t0 + t1) / 2, rtt };
}

/** Offset estimado a partir das amostras, ou null se não houver nenhuma. */
export function estimateOffset(samples: readonly Sample[]): number | null {
  if (samples.length === 0) return null;
  const byRtt = [...samples].sort((a, b) => a.rtt - b.rtt);
  // Com poucas amostras, descarta menos, mas sempre fica com pelo menos uma.
  const keep = Math.max(1, byRtt.length - DISCARD_HIGHEST_RTT);
  return median(byRtt.slice(0, keep).map((s) => s.offset));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export class ClockSync {
  private samples: Sample[] = [];
  private offset = 0;

  constructor(private readonly now: () => number = Date.now) {}

  /** Marca de tempo para enviar no `time.ping`. */
  pingTime(): number {
    return this.now();
  }

  onPong(t0: number, serverTime: number): void {
    const sample = sampleFromPong(t0, serverTime, this.now());
    if (!sample) return;
    this.samples.push(sample);
    if (this.samples.length > MAX_SAMPLES) this.samples.shift();
    this.offset = estimateOffset(this.samples) ?? this.offset;
  }

  /** Recomeça do zero, por exemplo depois de uma reconexão. Mantém o último offset até chegar amostra nova. */
  reset(): void {
    this.samples = [];
  }

  getOffset(): number {
    return this.offset;
  }

  hasSamples(): boolean {
    return this.samples.length > 0;
  }

  /** Hora atual no relógio do servidor, em epoch ms. */
  serverNow(): number {
    return this.now() + this.offset;
  }
}

export const clock = new ClockSync();
