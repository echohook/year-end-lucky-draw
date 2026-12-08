import assert from "node:assert/strict";
import test from "node:test";
import {
  drawContinuationWinners,
  drawRerollReplacements,
  getEligibleCountForNewRound,
  getRemainingPool,
  planNextRoundBatch,
  randomNumber,
  secureRandomInt,
  shouldPromptNextRound,
  shuffled,
} from "../app/lib/random.ts";
import {
  buildDrawResultsCsv,
  escapeCsvCell,
  normalizeDrawState,
  normalizeSettings,
  parseParticipantRows,
  validNumbers,
} from "../app/lib/types.ts";
import {
  detectImageMime,
  isValidUuid,
  passwordHash,
  safeEqualHex,
} from "../app/lib/security.ts";

test("secureRandomInt stays within bounds and handles edge case 1", () => {
  assert.equal(secureRandomInt(1), 0);
  for (let i = 0; i < 200; i++) {
    const value = secureRandomInt(10);
    assert.ok(Number.isInteger(value) && value >= 0 && value < 10);
  }
  assert.throws(() => secureRandomInt(0), RangeError);
  assert.throws(() => secureRandomInt(-5), RangeError);
});

test("shuffled preserves all unique elements without mutation", () => {
  const original = Array.from({ length: 50 }, (_, i) => i + 1);
  const result = shuffled(original);
  assert.equal(result.length, original.length);
  assert.deepEqual([...result].sort((a, b) => a - b), original);
  assert.equal(original[0], 1);
});

test("randomNumber stays within [1, total]", () => {
  for (let i = 0; i < 100; i++) {
    const n = randomNumber(100);
    assert.ok(Number.isInteger(n) && n >= 1 && n <= 100);
  }
});

test("getRemainingPool excludes both drawn and disqualified numbers", () => {
  const remaining = getRemainingPool(10, [1, 3, 5], [2, 3, 10]);
  assert.deepEqual(remaining, [4, 6, 7, 8, 9]);
});

test("shouldPromptNextRound triggers only after current round is fully exhausted", () => {
  // Still 2 remaining in current round -> exhaust them first before prompting
  assert.equal(
    shouldPromptNextRound({
      remainingCount: 2,
      pendingPrizeCounts: [5],
      participantCount: 10,
      disqualifiedCount: 1,
    }),
    false,
  );

  // 0 remaining and fresh round has enough eligible people -> prompt
  assert.equal(
    shouldPromptNextRound({
      remainingCount: 0,
      pendingPrizeCounts: [5],
      participantCount: 10,
      disqualifiedCount: 1,
    }),
    true,
  );

  // Too many disqualified so even a fresh round cannot satisfy the prize -> do not prompt
  assert.equal(
    shouldPromptNextRound({
      remainingCount: 0,
      pendingPrizeCounts: [5],
      participantCount: 10,
      disqualifiedCount: 7,
    }),
    false,
  );

  assert.equal(getEligibleCountForNewRound(10, [1, 2, 2, 99]), 8);
});

test("drawContinuationWinners guarantees no duplicate winners across split-round same prize", () => {
  const freshPool = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const firstPart = [9, 10];
  for (let run = 0; run < 50; run++) {
    const secondPart = drawContinuationWinners({
      freshRoundPool: freshPool,
      samePrizePreviousWinners: firstPart,
      neededCount: 3,
    });
    assert.ok(secondPart);
    assert.equal(secondPart.length, 3);
    const combined = [...firstPart, ...secondPart];
    assert.equal(new Set(combined).size, 5);
    assert.ok(!secondPart.includes(9) && !secondPart.includes(10));
  }

  // Returns null if not enough non-duplicate candidates exist
  assert.equal(
    drawContinuationWinners({
      freshRoundPool: [1, 2, 3],
      samePrizePreviousWinners: [2, 3],
      neededCount: 2,
    }),
    null,
  );
});

test("planNextRoundBatch handles both zero-duplicate rollover and multi-round small pools", () => {
  // 10 people total, 3 won in round 1, 7 still needed -> zero duplicates, finishes in round 2
  const normal = planNextRoundBatch({
    freshRoundPool: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    samePrizePreviousWinners: [1, 2, 3],
    neededCount: 7,
  });
  assert.ok(normal);
  assert.equal(normal.needsAnotherRound, false);
  assert.equal(normal.batch.length, 7);
  assert.equal(new Set([...normal.batch, 1, 2, 3]).size, 10);

  // 3 people total, 3 won in round 1, 7 still needed -> draws 3 in round 2 and signals another round
  const smallPool = planNextRoundBatch({
    freshRoundPool: [1, 2, 3],
    samePrizePreviousWinners: [1, 2, 3],
    neededCount: 7,
  });
  assert.ok(smallPool);
  assert.equal(smallPool.needsAnotherRound, true);
  assert.equal(smallPool.batch.length, 3);
  assert.equal(new Set(smallPool.batch).size, 3);
});

test("drawRerollReplacements never duplicates same-prize winners and supports end-of-round rollover", () => {
  // Case 1: After split-round draw where [9,10] won in round 1 and [1,2,3] won in round 2,
  // round 2 remaining includes [9,10] — rerolling #3 must NEVER pick 9 or 10 again.
  for (let i = 0; i < 40; i++) {
    const plan = drawRerollReplacements({
      currentRemaining: [4, 5, 9, 10],
      freshRoundPool: [1, 2, 4, 5, 6, 7, 8, 9, 10],
      samePrizeNumbers: [9, 10, 1, 2, 3],
      newlyAbsentNumbers: [3],
      neededCount: 1,
    });
    assert.ok(plan);
    assert.equal(plan.rolledOver, false);
    assert.ok(plan.replacements[0] === 4 || plan.replacements[0] === 5);
  }

  // Case 2: End-of-round reroll when currentRemaining is empty -> cleanly rolls over to next round
  const rollover = drawRerollReplacements({
    currentRemaining: [],
    freshRoundPool: [1, 2, 3, 4, 9],
    samePrizeNumbers: [9, 10],
    newlyAbsentNumbers: [10],
    neededCount: 1,
  });
  assert.ok(rollover);
  assert.equal(rollover.rolledOver, true);
  assert.equal(rollover.replacements.length, 1);
  assert.ok(![9, 10].includes(rollover.replacements[0]));
});

test("normalizeSettings clamps values, deduplicates prize ids, and rejects invalid URLs", () => {
  const settings = normalizeSettings({
    theme: "測試尾牙",
    participantCount: 5000,
    logo: "javascript:alert(1)",
    background: "/api/assets/file/550e8400-e29b-41d4-a716-446655440000",
    prizes: [
      { id: "dup", name: "  頭獎  ", count: 99, provider: "  總經理  " },
      { id: "dup", name: "二獎", count: 0, provider: "" },
    ],
  });

  assert.equal(settings.participantCount, 999);
  assert.equal(settings.logo, "");
  assert.equal(settings.background, "/api/assets/file/550e8400-e29b-41d4-a716-446655440000");
  assert.equal(settings.prizes[0].id, "dup");
  assert.equal(settings.prizes[1].id, "dup-1");
  assert.equal(settings.prizes[0].name, "頭獎");
  assert.equal(settings.prizes[0].count, 20);
  assert.equal(settings.prizes[1].count, 1);
});

test("normalizeDrawState filters out-of-range numbers and orphan prize ids", () => {
  const state = normalizeDrawState(
    {
      round: 2,
      drawn: [1, 2, 2, 101, -3],
      disqualified: [5, 200],
      completedPrizeIds: ["p1", "orphan", "p2"],
      drawResults: { p1: [1, 2, 999], orphan: [3], p2: [] },
    },
    100,
    new Set(["p1", "p2"]),
  );

  assert.equal(state.round, 2);
  assert.deepEqual(state.drawn, [1, 2]);
  assert.deepEqual(state.disqualified, [5]);
  assert.deepEqual(state.completedPrizeIds, ["p1"]);
  assert.deepEqual(state.drawResults, { p1: [1, 2] });
  assert.deepEqual(validNumbers([1, "2", 3.5, 10], 10), [1, 10]);
});

test("CSV export includes UTF-8 BOM and neutralizes formula injection", () => {
  assert.equal(escapeCsvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
  assert.equal(escapeCsvCell("Hello, \"World\""), '"Hello, ""World"""');

  const csv = buildDrawResultsCsv(
    "2026\n感恩尾牙",
    [{ id: "p1", name: "=頭獎", count: 2, provider: "福委會" }],
    ["p1"],
    { p1: [7, 42] },
  );

  assert.ok(csv.startsWith("\uFEFF"));
  assert.match(csv, /2026 感恩尾牙,'=頭獎,福委會,2,1,007/);
  assert.match(csv, /2026 感恩尾牙,'=頭獎,福委會,2,2,042/);
});

test("security helpers verify magic bytes, UUIDs, and PBKDF2 hashing", async () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]);
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  const html = new TextEncoder().encode("<script>alert(1)</script>");

  assert.equal(detectImageMime(png), "image/png");
  assert.equal(detectImageMime(jpg), "image/jpeg");
  assert.equal(detectImageMime(gif), "image/gif");
  assert.equal(detectImageMime(webp), "image/webp");
  assert.equal(detectImageMime(html), null);

  assert.equal(isValidUuid("550e8400-e29b-41d4-a716-446655440000"), true);
  assert.equal(isValidUuid("../etc/passwd"), false);

  const hash1 = await passwordHash("secret123", "00112233445566778899aabbccddeeff", 1000);
  const hash2 = await passwordHash("secret123", "00112233445566778899aabbccddeeff", 1000);
  const hash3 = await passwordHash("wrongpass", "00112233445566778899aabbccddeeff", 1000);
  assert.equal(safeEqualHex(hash1, hash2), true);
  assert.equal(safeEqualHex(hash1, hash3), false);
});

test("parseParticipantRows handles title row, headers, validation, and CSV export includes names", () => {
  const parsed = parseParticipantRows([
    ["參加抽獎人員名單"],
    ["序號", "科室", "姓名"],
    [2, "偵查科", "林美玲"],
    [1, "行政科", "王小明"],
    ["", "", ""],
  ]);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.deepEqual(parsed.participants, [
      { number: 1, department: "行政科", name: "王小明" },
      { number: 2, department: "偵查科", name: "林美玲" },
    ]);
    const csvWithPeople = buildDrawResultsCsv(
      "感恩尾牙",
      [{ id: "p1", name: "頭獎", count: 1, provider: "長官" }],
      ["p1"],
      { p1: [2] },
      parsed.participants,
    );
    assert.match(csvWithPeople, /得獎科室,得獎姓名/);
    assert.match(csvWithPeople, /002,偵查科,林美玲/);
  }

  // Duplicate number rejected
  const dup = parseParticipantRows([
    ["序號", "科室", "姓名"],
    [1, "行政科", "王小明"],
    [1, "資訊科", "陳志豪"],
  ]);
  assert.equal(dup.ok, false);

  // Missing name rejected
  const missingName = parseParticipantRows([
    ["序號", "科室", "姓名"],
    [3, "資訊科", ""],
  ]);
  assert.equal(missingName.ok, false);
});
