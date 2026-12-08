/**
 * Cryptographically secure uniform random integer in [0, maxExclusive).
 * Uses rejection sampling over Uint32Array to eliminate modulo bias.
 */
export function secureRandomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new RangeError("maxExclusive must be a positive integer");
  }
  if (maxExclusive === 1) return 0;

  const range = 0x1_0000_0000; // 2^32
  const limit = range - (range % maxExclusive);
  const buffer = new Uint32Array(1);

  while (true) {
    crypto.getRandomValues(buffer);
    const value = buffer[0];
    if (value < limit) {
      return value % maxExclusive;
    }
  }
}

export function randomNumber(total: number): number {
  return secureRandomInt(Math.max(1, Math.floor(total))) + 1;
}

/**
 * Cryptographically unbiased Fisher-Yates shuffle.
 */
export function shuffled<T>(values: readonly T[]): T[] {
  const pool = [...values];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

export function getRemainingPool(
  participantCount: number,
  drawn: readonly number[],
  disqualified: readonly number[],
): number[] {
  const used = new Set<number>([...drawn, ...disqualified]);
  const pool: number[] = [];
  for (let n = 1; n <= participantCount; n++) {
    if (!used.has(n)) pool.push(n);
  }
  return pool;
}

/**
 * Compute how many eligible participants exist in a fresh round
 * (disqualified numbers remain excluded across rounds).
 */
export function getEligibleCountForNewRound(
  participantCount: number,
  disqualified: readonly number[],
): number {
  const disqualifiedSet = new Set(
    disqualified.filter((n) => Number.isInteger(n) && n >= 1 && n <= participantCount),
  );
  return Math.max(0, participantCount - disqualifiedSet.size);
}

/**
 * Determine if the current round cannot fulfill the next prize (or is exhausted)
 * while there are still pending prizes AND enough eligible participants for a new round.
 */
export function shouldPromptNextRound(params: {
  remainingCount: number;
  pendingPrizeCounts: readonly number[];
  participantCount: number;
  disqualifiedCount: number;
}): boolean {
  const { remainingCount, pendingPrizeCounts, participantCount, disqualifiedCount } = params;
  if (pendingPrizeCounts.length === 0) return false;
  const minNeeded = Math.min(...pendingPrizeCounts);
  if (remainingCount >= minNeeded) return false;
  const freshRoundPoolSize = Math.max(0, participantCount - disqualifiedCount);
  return freshRoundPoolSize >= minNeeded;
}
