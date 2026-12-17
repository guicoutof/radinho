// ULID monotônico: 10 caracteres de tempo + 16 de aleatoriedade, em base32 de
// Crockford. IDs gerados em sequência sempre ficam em ordem crescente, mesmo
// no mesmo milissegundo. Isso importa porque a fila é ordenada por `id`, e
// dentro de um Durable Object o `Date.now()` não avança durante a execução.

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const TIME_LEN = 10;
const RANDOM_LEN = 16;

export class UlidFactory {
  private lastTime = -1;
  private lastRandom: number[] = [];

  next(now: number = Date.now()): string {
    if (now <= this.lastTime) {
      this.increment();
    } else {
      this.lastTime = now;
      this.lastRandom = randomDigits();
    }
    return encodeTime(this.lastTime) + this.lastRandom.map((d) => ALPHABET[d]).join("");
  }

  private increment(): void {
    for (let i = RANDOM_LEN - 1; i >= 0; i--) {
      if (this.lastRandom[i]! < 31) {
        this.lastRandom[i]!++;
        return;
      }
      this.lastRandom[i] = 0;
    }
    // Estourou 2^80 IDs no mesmo milissegundo: avança o relógio lógico.
    this.lastTime++;
  }
}

function encodeTime(time: number): string {
  let out = "";
  let t = time;
  for (let i = 0; i < TIME_LEN; i++) {
    out = ALPHABET[t % 32] + out;
    t = Math.floor(t / 32);
  }
  return out;
}

function randomDigits(): number[] {
  const bytes = new Uint8Array(RANDOM_LEN);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b & 31);
}
