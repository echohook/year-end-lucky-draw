import assert from "node:assert/strict";
import test from "node:test";
import {
  getEligibleCountForNewRound,
  getRemainingPool,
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

test("shouldPromptNextRound prevents deadlock when remaining < next prize count", () => {
  // 2 numbers remaining, next prize needs 5, 10 participants total (1 disqualified -> 9 eligible)
  assert.equal(
    shouldPromptNextRound({
      remainingCount: 2,
      pendingPrizeCounts: [5],
      participantCount: 10,
      disqualifiedCount: 1,
    }),
    true,
  );

  // Enough remaining numbers -> do not prompt
  assert.equal(
    shouldPromptNextRound({
      remainingCount: 5,
      pendingPrizeCounts: [5],
      participantCount: 10,
      disqualifiedCount: 1,
    }),
    false,
  );

  // Too many disqualified so even a fresh round cannot satisfy the prize -> do not prompt
  assert.equal(
    shouldPromptNextRound({
      remainingCount: 2,
      pendingPrizeCounts: [5],
      participantCount: 10,
      disqualifiedCount: 7,
    }),
    false,
  );

  assert.equal(getEligibleCountForNewRound(10, [1, 2, 2, 99]), 8);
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
