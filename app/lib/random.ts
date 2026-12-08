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
  customNumbers?: readonly number[],
): number[] {
  const used = new Set<number>([...drawn, ...disqualified]);
  if (customNumbers && customNumbers.length > 0) {
    return customNumbers.filter((n) => !used.has(n));
  }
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
  customNumbers?: readonly number[],
): number {
  const disqualifiedSet = new Set(disqualified);
  if (customNumbers && customNumbers.length > 0) {
    return customNumbers.filter((n) => !disqualifiedSet.has(n)).length;
  }
  const validDisqualified = [...disqualifiedSet].filter(
    (n) => Number.isInteger(n) && n >= 1 && n <= participantCount,
  );
  return Math.max(0, participantCount - validDisqualified.length);
}

/**
 * Determine if the current round is completely exhausted while there are still
 * pending prizes and eligible participants for a new round.
 */
export function shouldPromptNextRound(params: {
  remainingCount: number;
  pendingPrizeCounts: readonly number[];
  participantCount: number;
  disqualifiedCount: number;
}): boolean {
  const { remainingCount, pendingPrizeCounts, participantCount, disqualifiedCount } = params;
  if (pendingPrizeCounts.length === 0) return false;
  if (remainingCount > 0) return false;
  const minNeeded = Math.min(...pendingPrizeCounts);
  const freshRoundPoolSize = Math.max(0, participantCount - disqualifiedCount);
  return freshRoundPoolSize >= minNeeded;
}

/**
 * Plan the next batch of winners for a split-round draw after starting a new round:
 * 1. If enough non-duplicate candidates exist to finish the prize, strictly exclude
 *    everyone who already won this same prize (zero same-prize duplicates).
 * 2. If the fresh round pool can finish the prize but requires some prior winners,
 *    prioritize all non-duplicate candidates first, then fill the rest without
 *    repeating anyone within this new round.
 * 3. If even the entire fresh round pool is smaller than `neededCount` (e.g. 3 people
 *    drawing a 10-winner prize), draw the entire fresh round pool now and signal
 *    `needsAnotherRound: true` so the host is prompted again for the following round.
 */
export function planNextRoundBatch(params: {
  freshRoundPool: readonly number[];
  samePrizePreviousWinners: readonly number[];
  neededCount: number;
}): { batch: number[]; needsAnotherRound: boolean } | null {
  const { freshRoundPool, samePrizePreviousWinners, neededCount } = params;
  if (freshRoundPool.length === 0 || neededCount <= 0) return null;

  const prevSet = new Set(samePrizePreviousWinners);
  const nonDuplicates = freshRoundPool.filter((n) => !prevSet.has(n));

  if (nonDuplicates.length >= neededCount) {
    return {
      batch: shuffled(nonDuplicates).slice(0, neededCount),
      needsAnotherRound: false,
    };
  }

  if (freshRoundPool.length >= neededCount) {
    const alreadyWonInFresh = freshRoundPool.filter((n) => prevSet.has(n));
    const batch = [
      ...shuffled(nonDuplicates),
      ...shuffled(alreadyWonInFresh).slice(0, neededCount - nonDuplicates.length),
    ];
    return { batch, needsAnotherRound: false };
  }

  // Entire fresh round pool is smaller than remaining slots -> exhaust this round too.
  return {
    batch: shuffled(freshRoundPool),
    needsAnotherRound: true,
  };
}

/**
 * Legacy helper alias kept for strict single-rollover non-duplicate checks.
 */
export function drawContinuationWinners(params: {
  freshRoundPool: readonly number[];
  samePrizePreviousWinners: readonly number[];
  neededCount: number;
}): number[] | null {
  const { freshRoundPool, samePrizePreviousWinners, neededCount } = params;
  const excluded = new Set(samePrizePreviousWinners);
  const candidates = freshRoundPool.filter((n) => !excluded.has(n));
  if (candidates.length < neededCount) return null;
  return shuffled(candidates).slice(0, neededCount);
}

/**
 * Draw replacement winners for absent slots.
 * - Always excludes every number already present in the same prize (`samePrizeNumbers`)
 *   and all disqualified numbers (including the newly absent ones).
 * - Uses remaining numbers in the current round first; if insufficient, automatically
 *   rolls over to a fresh round (still excluding same-prize winners & disqualified).
 */
export function drawRerollReplacements(params: {
  currentRemaining: readonly number[];
  freshRoundPool: readonly number[];
  samePrizeNumbers: readonly number[];
  newlyAbsentNumbers: readonly number[];
  neededCount: number;
}): { replacements: number[]; rolledOver: boolean; nextRoundDrawn: number[] } | null {
  const {
    currentRemaining,
    freshRoundPool,
    samePrizeNumbers,
    newlyAbsentNumbers,
    neededCount,
  } = params;
  const blocked = new Set<number>([...samePrizeNumbers, ...newlyAbsentNumbers]);
  const primaryCandidates = currentRemaining.filter((n) => !blocked.has(n));

  if (primaryCandidates.length >= neededCount) {
    const replacements = shuffled(primaryCandidates).slice(0, neededCount);
    return { replacements, rolledOver: false, nextRoundDrawn: [] };
  }

  // Exhaust primary candidates first, then continue from a fresh round without duplicates.
  const firstPart = shuffled(primaryCandidates);
  const stillNeeded = neededCount - firstPart.length;
  const secondBlocked = new Set<number>([...blocked, ...firstPart]);
  const secondCandidates = freshRoundPool.filter((n) => !secondBlocked.has(n));
  if (secondCandidates.length < stillNeeded) return null;

  const secondPart = shuffled(secondCandidates).slice(0, stillNeeded);
  return {
    replacements: [...firstPart, ...secondPart],
    rolledOver: true,
    nextRoundDrawn: secondPart,
  };
}
