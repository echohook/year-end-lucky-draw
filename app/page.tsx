"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConfettiBurst } from "./components/ConfettiBurst";
import {
  loadLocalAudioBuffers,
  playCelebrationFanfare,
  playRollTick,
  playSlotStopChime,
  startRollingSound,
} from "./lib/audio";
import {
  drawRerollReplacements,
  getEligibleCountForNewRound,
  getRemainingPool,
  planNextRoundBatch,
  randomNumber,
  secureRandomInt,
  shouldPromptNextRound,
  shuffled,
} from "./lib/random";
import {
  DEFAULTS,
  EMPTY_DRAW_STATE,
  normalizeDrawState,
  normalizeSettings,
  STORAGE_KEYS,
  validNumbers,
  type DrawResults,
  type DrawState,
  type Participant,
  type Settings,
} from "./lib/types";

type DrawMode = "smart" | "sequential";

type PendingSplitDraw = {
  prizeId: string;
  totalCount: number;
  drawnSoFar: number[];
};

function PrizeName({ name }: { name: string }) {
  const lengthClass = name.length > 26 ? "is-very-long" : name.length > 15 ? "is-long" : "";
  const match = name.match(/^(.+?[：:])\s*(.+)$/);
  if (!match) {
    return (
      <strong className={`prize-name ${lengthClass}`.trim()}>
        <span className="prize-name-text">{name}</span>
      </strong>
    );
  }
  return (
    <strong className={`prize-name ${lengthClass}`.trim()}>
      <span className="prize-name-prefix">{match[1]}</span>
      <span className="prize-name-text">{match[2]}</span>
    </strong>
  );
}

function WaveText({ text }: { text: string }) {
  const characters = [...text];
  return (
    <span className="wave-text" aria-label={text}>
      {characters.map((character, index) => (
        <span
          aria-hidden="true"
          style={{ animationDelay: `${(characters.length - 1 - index) * -0.12}s` }}
          key={`${character}-${index}`}
        >
          {character}
        </span>
      ))}
    </span>
  );
}

function PlaceholderLogo() {
  return (
    <div className="placeholder-logo" aria-label="預設活動 Logo">
      <span>LUCKY</span>
      <strong>福</strong>
      <small>YEAR END PARTY</small>
    </div>
  );
}

function saveStateToLocalStorage(state: DrawState) {
  try {
    localStorage.setItem(STORAGE_KEYS.drawn, JSON.stringify(state.drawn));
    localStorage.setItem(STORAGE_KEYS.disqualified, JSON.stringify(state.disqualified));
    localStorage.setItem(STORAGE_KEYS.completedPrizes, JSON.stringify(state.completedPrizeIds));
    localStorage.setItem(STORAGE_KEYS.drawResults, JSON.stringify(state.drawResults));
    localStorage.setItem(STORAGE_KEYS.round, String(state.round));
  } catch {
    // Ignore storage quota errors in restricted browsing modes.
  }
}

export default function DrawPage() {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [drawn, setDrawn] = useState<number[]>([]);
  const [disqualified, setDisqualified] = useState<number[]>([]);
  const [slots, setSlots] = useState<(number | null)[]>([]);
  const [rolling, setRolling] = useState<boolean[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [error, setError] = useState("");
  const [syncWarning, setSyncWarning] = useState("");
  const [selectedPrizeId, setSelectedPrizeId] = useState(DEFAULTS.prizes[0].id);
  const [completedPrizeIds, setCompletedPrizeIds] = useState<string[]>([]);
  const [drawResults, setDrawResults] = useState<DrawResults>({});
  const [celebrationRun, setCelebrationRun] = useState(0);
  const [celebrationDurationMs, setCelebrationDurationMs] = useState(2600);
  const [round, setRound] = useState(1);
  const [roundPrompt, setRoundPrompt] = useState(false);
  const [pendingSplitDraw, setPendingSplitDraw] = useState<PendingSplitDraw | null>(null);
  const [viewMode, setViewMode] = useState<"welcome" | "draw">("welcome");
  const [absentIndices, setAbsentIndices] = useState<number[]>([]);
  const [settingsReady, setSettingsReady] = useState(false);
  const [muted, setMuted] = useState(false);
  const [drawMode, setDrawMode] = useState<DrawMode>("smart");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [prizeMenuOpen, setPrizeMenuOpen] = useState(false);
  const [participants, setParticipants] = useState<Participant[]>([]);

  const timerIds = useRef<number[]>([]);
  const prizeMenuRef = useRef<HTMLDivElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const rollSoundBufferRef = useRef<AudioBuffer | null>(null);
  const fanfareBufferRef = useRef<AudioBuffer | null>(null);
  const suppressTouchClickUntilRef = useRef(0);
  const mutedRef = useRef(false);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const clearTimers = useCallback(() => {
    timerIds.current.forEach((id) => window.clearTimeout(id));
    timerIds.current = [];
  }, []);

  const getAudioContext = useCallback(() => {
    const context = audioContextRef.current || new AudioContext();
    audioContextRef.current = context;
    if (context.state === "suspended") void context.resume();
    return context;
  }, []);

  const persistDrawState = useCallback(async (nextState: DrawState) => {
    saveStateToLocalStorage(nextState);
    try {
      const response = await fetch("/api/draw-state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextState),
      });
      if (!response.ok) throw new Error("Sync failed");
      setSyncWarning("");
    } catch {
      setSyncWarning("雲端同步暫時失敗，抽獎紀錄已暫存於本機");
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      void audioContextRef.current?.close();
    };
  }, [clearTimers]);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const context = audioContextRef.current || new AudioContext();
    audioContextRef.current = context;
    void loadLocalAudioBuffers(context).then(({ rollSound, fanfare }) => {
      if (cancelled) return;
      rollSoundBufferRef.current = rollSound;
      fanfareBufferRef.current = fanfare;
      if (fanfare) {
        setCelebrationDurationMs(Math.max(2300, Math.round(fanfare.duration * 1000)));
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const hydrate = window.setTimeout(async () => {
      try {
        const savedMuted = localStorage.getItem(STORAGE_KEYS.muted);
        if (savedMuted === "1") setMuted(true);
        const savedMode = localStorage.getItem(STORAGE_KEYS.drawMode);
        if (savedMode === "sequential" || savedMode === "smart") setDrawMode(savedMode);

        const [settingsRes, drawStateRes, participantsRes] = await Promise.all([
          fetch("/api/settings", { cache: "no-store" }),
          fetch("/api/draw-state", { cache: "no-store" }),
          fetch("/api/participants", { cache: "no-store" }),
        ]);

        if (participantsRes.ok) {
          const pJson = (await participantsRes.json()) as { participants: Participant[] };
          setParticipants(Array.isArray(pJson.participants) ? pJson.participants : []);
        }

        const savedSettings = localStorage.getItem(STORAGE_KEYS.settings);
        const settingsJson = settingsRes.ok
          ? ((await settingsRes.json()) as { settings: Settings; initialized: boolean })
          : null;

        let activeSettings = DEFAULTS;
        if (settingsJson?.initialized) {
          activeSettings = normalizeSettings(settingsJson.settings as unknown as Record<string, unknown>);
          localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(activeSettings));
        } else if (savedSettings) {
          activeSettings = normalizeSettings(JSON.parse(savedSettings) as Record<string, unknown>);
        }
        setSettings(activeSettings);

        const activePrizeIds = new Set(activeSettings.prizes.map((p) => p.id));
        const drawStateJson = drawStateRes.ok
          ? ((await drawStateRes.json()) as { state: DrawState; initialized: boolean })
          : null;

        let hydratedState: DrawState = EMPTY_DRAW_STATE;
        if (drawStateJson?.initialized) {
          hydratedState = normalizeDrawState(
            drawStateJson.state,
            activeSettings.participantCount,
            activePrizeIds,
          );
          saveStateToLocalStorage(hydratedState);
        } else {
          // Legacy localStorage migration fallback
          const savedDrawn = localStorage.getItem(STORAGE_KEYS.drawn);
          const savedCompleted = localStorage.getItem(STORAGE_KEYS.completedPrizes);
          const savedResults = localStorage.getItem(STORAGE_KEYS.drawResults);
          const savedRound = localStorage.getItem(STORAGE_KEYS.round);
          const savedDisqualified = localStorage.getItem(STORAGE_KEYS.disqualified);

          const completed: string[] = savedCompleted ? JSON.parse(savedCompleted) : [];
          let rawResults: DrawResults = savedResults ? JSON.parse(savedResults) : {};
          if (!savedResults && savedDrawn && completed.length) {
            const legacyNumbers = validNumbers(JSON.parse(savedDrawn), activeSettings.participantCount);
            let offset = 0;
            rawResults = Object.fromEntries(
              completed.map((id) => {
                const count = activeSettings.prizes.find((prize) => prize.id === id)?.count || 0;
                const numbers = legacyNumbers.slice(offset, offset + count);
                offset += count;
                return [id, numbers];
              }),
            );
          }

          hydratedState = normalizeDrawState(
            {
              round: Number(savedRound) || 1,
              drawn: savedDrawn ? JSON.parse(savedDrawn) : Object.values(rawResults).flat(),
              disqualified: savedDisqualified ? JSON.parse(savedDisqualified) : [],
              completedPrizeIds: completed,
              drawResults: rawResults,
            },
            activeSettings.participantCount,
            activePrizeIds,
          );
        }

        setRound(hydratedState.round);
        setDrawn(hydratedState.drawn);
        setDisqualified(hydratedState.disqualified);
        setCompletedPrizeIds(hydratedState.completedPrizeIds);
        setDrawResults(hydratedState.drawResults);

        const firstPending = activeSettings.prizes.find(
          (p) => !hydratedState.completedPrizeIds.includes(p.id),
        );
        setSelectedPrizeId(firstPending?.id || activeSettings.prizes[0]?.id || "");
      } catch {
        setError("儲存資料讀取失敗，請到後台重新儲存設定");
      } finally {
        setSettingsReady(true);
      }
    }, 0);

    return () => {
      window.clearTimeout(hydrate);
    };
  }, []);

  const participantNumbers = useMemo(
    () => (participants.length > 0 ? participants.map((p) => p.number) : undefined),
    [participants],
  );
  const participantMap = useMemo(
    () => new Map(participants.map((p) => [p.number, p])),
    [participants],
  );
  const pickRandomDisplayNumber = useCallback(() => {
    if (participantNumbers && participantNumbers.length > 0) {
      return participantNumbers[secureRandomInt(participantNumbers.length)];
    }
    return randomNumber(settings.participantCount);
  }, [participantNumbers, settings.participantCount]);

  const hasParticipants = participants.length > 0;
  const remaining = useMemo(
    () =>
      hasParticipants
        ? getRemainingPool(settings.participantCount, drawn, disqualified, participantNumbers)
        : [],
    [disqualified, drawn, hasParticipants, participantNumbers, settings.participantCount],
  );
  const completedPrizeSet = useMemo(() => new Set(completedPrizeIds), [completedPrizeIds]);
  const pendingPrizes = useMemo(
    () => settings.prizes.filter((prize) => !completedPrizeSet.has(prize.id)),
    [completedPrizeSet, settings.prizes],
  );
  const displayedPrize = useMemo(
    () => settings.prizes.find((prize) => prize.id === selectedPrizeId) || pendingPrizes[0],
    [pendingPrizes, selectedPrizeId, settings.prizes],
  );
  const selectedPrize =
    displayedPrize && !completedPrizeSet.has(displayedPrize.id) ? displayedPrize : undefined;
  const eligibleNextRoundCount = useMemo(
    () =>
      hasParticipants
        ? getEligibleCountForNewRound(settings.participantCount, disqualified, participantNumbers)
        : 0,
    [disqualified, hasParticipants, participantNumbers, settings.participantCount],
  );
  const canEnterNextRoundForSelected = Boolean(
    selectedPrize && remaining.length === 0 && eligibleNextRoundCount > 0,
  );
  const stageStyle = useMemo(
    () =>
      settings.background
        ? {
            backgroundImage: `linear-gradient(rgba(36,3,7,.38),rgba(72,7,14,.52)),url(${settings.background})`,
            backgroundPosition: "center",
            backgroundSize: "cover",
          }
        : undefined,
    [settings.background],
  );

  const toggleMute = useCallback(() => {
    setMuted((current) => {
      const next = !current;
      try {
        localStorage.setItem(STORAGE_KEYS.muted, next ? "1" : "0");
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

  const toggleDrawMode = useCallback(() => {
    setDrawMode((current) => {
      const next: DrawMode = current === "smart" ? "sequential" : "smart";
      try {
        localStorage.setItem(STORAGE_KEYS.drawMode, next);
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be unsupported or blocked on some mobile browsers.
    }
  }, []);

  const enterDrawView = useCallback(() => {
    setSelectedPrizeId(pendingPrizes[0]?.id || "");
    setSlots([]);
    setRolling([]);
    setAbsentIndices([]);
    setError("");
    setCelebrationRun(0);
    setViewMode("draw");
  }, [pendingPrizes]);

  function choosePrize(prizeId: string) {
    setSelectedPrizeId(prizeId);
    setSlots([]);
    setRolling([]);
    setError("");
    setCelebrationRun(0);
    setAbsentIndices([]);
    setPrizeMenuOpen(false);
  }

  const finishDraw = useCallback(
    (
      prizeId: string,
      winners: number[],
      audioContext: AudioContext,
      overrideRound?: number,
      overrideDrawn?: number[],
    ) => {
      const activeRound = overrideRound ?? round;
      const nextDrawn = overrideDrawn ?? [...new Set([...drawn, ...winners])];
      const nextCompleted = [...new Set([...completedPrizeIds, prizeId])];
      const nextResults: DrawResults = { ...drawResults, [prizeId]: winners };
      const nextState: DrawState = {
        round: activeRound,
        drawn: nextDrawn,
        disqualified,
        completedPrizeIds: nextCompleted,
        drawResults: nextResults,
      };

      setRound(activeRound);
      setDrawn(nextDrawn);
      setCompletedPrizeIds(nextCompleted);
      setDrawResults(nextResults);
      setPendingSplitDraw(null);
      setIsDrawing(false);
      void persistDrawState(nextState);

      const remainingAfter = getRemainingPool(
        settings.participantCount,
        nextDrawn,
        disqualified,
        participantNumbers,
      ).length;
      const stillPendingCounts = settings.prizes
        .filter((prize) => !nextCompleted.includes(prize.id))
        .map((prize) => prize.count);
      const totalPoolSize = participantNumbers ? participantNumbers.length : settings.participantCount;

      if (
        shouldPromptNextRound({
          remainingCount: remainingAfter,
          pendingPrizeCounts: stillPendingCounts,
          participantCount: totalPoolSize,
          disqualifiedCount: disqualified.length,
        })
      ) {
        setRoundPrompt(true);
      }

      playCelebrationFanfare(audioContext, fanfareBufferRef.current, mutedRef.current);
      window.requestAnimationFrame(() => setCelebrationRun((current) => current + 1));
    },
    [
      completedPrizeIds,
      disqualified,
      drawResults,
      drawn,
      persistDrawState,
      participantNumbers,
      round,
      settings.participantCount,
      settings.prizes,
    ],
  );

  const animateRange = useCallback(
    (params: {
      startIndex: number;
      winners: number[];
      totalSlots: number;
      audioContext: AudioContext;
      onComplete: () => void;
    }) => {
      const { startIndex, winners, totalSlots, audioContext, onComplete } = params;
      const useSimultaneous = drawMode === "smart" && winners.length >= 4;

      if (useSimultaneous) {
        const baseRollMs = 1500;
        const staggerMs = winners.length <= 10 ? 280 : 190;
        const totalDurationMs = baseRollMs + (winners.length - 1) * staggerMs;
        const stopAt = winners.map((_, idx) => baseRollMs + idx * staggerMs);
        const stoppedFlags = Array<boolean>(winners.length).fill(false);

        const startTimer = window.setTimeout(() => {
          setRolling((current) => {
            const next = current.length === totalSlots ? [...current] : Array(totalSlots).fill(false);
            for (let i = 0; i < winners.length; i++) next[startIndex + i] = true;
            return next;
          });
          setSlots((current) => {
            const next =
              current.length === totalSlots
                ? [...current]
                : Array.from({ length: totalSlots }, () => null);
            for (let i = 0; i < winners.length; i++) next[startIndex + i] = pickRandomDisplayNumber();
            return next;
          });
          const startedAt = performance.now();
          startRollingSound(audioContext, rollSoundBufferRef.current, totalDurationMs, mutedRef.current);

          const tick = () => {
            const elapsed = performance.now() - startedAt;
            const overallProgress = Math.min(elapsed / totalDurationMs, 1);
            let newlyStopped = false;

            const rangeSlots: number[] = [];
            const rangeRolling: boolean[] = [];

            for (let i = 0; i < winners.length; i++) {
              if (elapsed >= stopAt[i]) {
                if (!stoppedFlags[i]) {
                  stoppedFlags[i] = true;
                  newlyStopped = true;
                }
                rangeSlots.push(winners[i]);
                rangeRolling.push(false);
              } else {
                rangeSlots.push(pickRandomDisplayNumber());
                rangeRolling.push(true);
              }
            }

            setSlots((current) => {
              const next = [...current];
              for (let i = 0; i < winners.length; i++) next[startIndex + i] = rangeSlots[i];
              return next;
            });
            setRolling((current) => {
              const next = [...current];
              for (let i = 0; i < winners.length; i++) next[startIndex + i] = rangeRolling[i];
              return next;
            });

            if (newlyStopped) {
              playSlotStopChime(audioContext, mutedRef.current);
            } else if (!rollSoundBufferRef.current) {
              playRollTick(audioContext, overallProgress, mutedRef.current);
            }

            if (stoppedFlags.every(Boolean)) {
              onComplete();
              return;
            }

            const delay = 45 + overallProgress * 55;
            const nextTimer = window.setTimeout(tick, delay);
            timerIds.current.push(nextTimer);
          };

          tick();
        }, 0);
        timerIds.current.push(startTimer);
        return;
      }

      const startWinner = (offset: number) => {
        const slotIdx = startIndex + offset;
        const winner = winners[offset];
        const startTimer = window.setTimeout(() => {
          setRolling((current) => current.map((value, i) => (i === slotIdx ? true : value)));
          setSlots((current) =>
            current.map((n, i) => (i === slotIdx ? pickRandomDisplayNumber() : n)),
          );
          const rollStartedAt = performance.now();
          const rollDuration = 2400;
          startRollingSound(audioContext, rollSoundBufferRef.current, rollDuration, mutedRef.current);

          const rollStep = () => {
            const progress = Math.min((performance.now() - rollStartedAt) / rollDuration, 1);
            if (progress >= 1) {
              setSlots((current) => current.map((n, i) => (i === slotIdx ? winner : n)));
              setRolling((current) => current.map((value, i) => (i === slotIdx ? false : value)));
              if (offset < winners.length - 1) {
                playSlotStopChime(audioContext, mutedRef.current);
                startWinner(offset + 1);
              } else {
                onComplete();
              }
              return;
            }

            setSlots((current) =>
              current.map((n, i) => (i === slotIdx ? pickRandomDisplayNumber() : n)),
            );
            if (!rollSoundBufferRef.current) {
              playRollTick(audioContext, progress, mutedRef.current);
            }
            const easedProgress = 1 - Math.pow(1 - progress, 3);
            const nextDelay = 35 + Math.pow(easedProgress, 3) * 440;
            const stepTimer = window.setTimeout(rollStep, nextDelay);
            timerIds.current.push(stepTimer);
          };

          rollStep();
        }, 0);
        timerIds.current.push(startTimer);
      };

      startWinner(0);
    },
    [drawMode, pickRandomDisplayNumber],
  );

  const beginNextRound = useCallback(() => {
    const nextRound = round + 1;

    if (pendingSplitDraw) {
      const { prizeId, totalCount, drawnSoFar } = pendingSplitDraw;
      const neededCount = totalCount - drawnSoFar.length;
      const freshPool = getRemainingPool(
        settings.participantCount,
        [],
        disqualified,
        participantNumbers,
      );
      const plan = planNextRoundBatch({
        freshRoundPool: freshPool,
        samePrizePreviousWinners: drawnSoFar,
        neededCount,
      });

      if (!plan) {
        setRoundPrompt(false);
        setPendingSplitDraw(null);
        setIsDrawing(false);
        setError("目前沒有符合資格的可抽人員");
        return;
      }

      setRound(nextRound);
      setDrawn([]);
      setRoundPrompt(false);
      setError("");
      setIsDrawing(true);

      const audioContext = getAudioContext();
      clearTimers();
      animateRange({
        startIndex: drawnSoFar.length,
        winners: plan.batch,
        totalSlots: totalCount,
        audioContext,
        onComplete: () => {
          const updatedWinners = [...drawnSoFar, ...plan.batch];
          if (plan.needsAnotherRound) {
            setDrawn(plan.batch);
            setIsDrawing(false);
            setPendingSplitDraw({
              prizeId,
              totalCount,
              drawnSoFar: updatedWinners,
            });
            setRoundPrompt(true);
            playSlotStopChime(audioContext, mutedRef.current);
          } else {
            finishDraw(prizeId, updatedWinners, audioContext, nextRound, plan.batch);
          }
        },
      });
      return;
    }

    const nextState: DrawState = {
      round: nextRound,
      drawn: [],
      // Keep disqualified (absent) numbers excluded across rounds as requested.
      disqualified,
      completedPrizeIds,
      drawResults,
    };
    setRound(nextRound);
    setDrawn([]);
    setSlots([]);
    setRolling([]);
    setAbsentIndices([]);
    setError("");
    setRoundPrompt(false);
    if (pendingPrizes[0]) setSelectedPrizeId(pendingPrizes[0].id);
    void persistDrawState(nextState);
  }, [
    animateRange,
    clearTimers,
    completedPrizeIds,
    disqualified,
    drawResults,
    finishDraw,
    getAudioContext,
    participantNumbers,
    pendingPrizes,
    pendingSplitDraw,
    persistDrawState,
    round,
    settings.participantCount,
  ]);

  const draw = useCallback(() => {
    if (isDrawing || !selectedPrize || !hasParticipants) return;

    if (eligibleNextRoundCount === 0) {
      setError("目前沒有符合資格的可抽人員");
      return;
    }

    if (remaining.length === 0) {
      setRoundPrompt(true);
      return;
    }

    clearTimers();
    setPrizeMenuOpen(false);
    const pool = shuffled(remaining);
    const audioContext = getAudioContext();
    setError("");
    setCelebrationRun(0);
    setAbsentIndices([]);
    setIsDrawing(true);
    setSlots(Array.from({ length: selectedPrize.count }, () => null));
    setRolling(Array(selectedPrize.count).fill(false));

    // Split-round draw: exhaust all remaining people in the current round first,
    // then prompt for the next round before drawing the rest of this prize.
    if (selectedPrize.count > remaining.length) {
      const firstPartWinners = pool;
      animateRange({
        startIndex: 0,
        winners: firstPartWinners,
        totalSlots: selectedPrize.count,
        audioContext,
        onComplete: () => {
          const exhaustedDrawn = [...new Set([...drawn, ...firstPartWinners])];
          setDrawn(exhaustedDrawn);
          setIsDrawing(false);
          setPendingSplitDraw({
            prizeId: selectedPrize.id,
            totalCount: selectedPrize.count,
            drawnSoFar: firstPartWinners,
          });
          setRoundPrompt(true);
          playSlotStopChime(audioContext, mutedRef.current);
        },
      });
      return;
    }

    const winners = pool.slice(0, selectedPrize.count);
    animateRange({
      startIndex: 0,
      winners,
      totalSlots: selectedPrize.count,
      audioContext,
      onComplete: () => {
        finishDraw(selectedPrize.id, winners, audioContext);
      },
    });
  }, [
    animateRange,
    clearTimers,
    drawn,
    eligibleNextRoundCount,
    finishDraw,
    getAudioContext,
    hasParticipants,
    isDrawing,
    remaining,
    selectedPrize,
  ]);

  function markAbsent(index: number) {
    if (isDrawing || slots[index] === null) return;
    setAbsentIndices((current) =>
      current.includes(index) ? current.filter((value) => value !== index) : [...current, index],
    );
  }

  const canRerollAbsent = useMemo(() => {
    if (absentIndices.length === 0) return false;
    const currentSlotNumbers = slots.filter((n): n is number => n !== null);
    const absentNumbers = absentIndices
      .map((idx) => slots[idx])
      .filter((n): n is number => n !== null);
    const nextDisq = [...new Set([...disqualified, ...absentNumbers])];
    const freshPool = getRemainingPool(
      settings.participantCount,
      [],
      nextDisq,
      participantNumbers,
    );
    const blocked = new Set<number>([...currentSlotNumbers, ...absentNumbers]);
    const currentCandidates = remaining.filter((n) => !blocked.has(n));
    if (currentCandidates.length >= absentIndices.length) return true;
    const secondBlocked = new Set<number>([...blocked, ...currentCandidates]);
    const rolloverCandidates = freshPool.filter((n) => !secondBlocked.has(n));
    return currentCandidates.length + rolloverCandidates.length >= absentIndices.length;
  }, [
    absentIndices,
    disqualified,
    participantNumbers,
    remaining,
    settings.participantCount,
    slots,
  ]);

  const rerollAbsentWinners = useCallback(() => {
    if (isDrawing || !displayedPrize || absentIndices.length === 0) return;

    const currentSlotNumbers = slots.filter((n): n is number => n !== null);
    const absentNumbers = absentIndices
      .map((slotIndex) => slots[slotIndex])
      .filter((number): number is number => number !== null);
    const nextDisqualified = [...new Set([...disqualified, ...absentNumbers])];
    const freshPool = getRemainingPool(
      settings.participantCount,
      [],
      nextDisqualified,
      participantNumbers,
    );
    const plan = drawRerollReplacements({
      currentRemaining: remaining,
      freshRoundPool: freshPool,
      samePrizeNumbers: currentSlotNumbers,
      newlyAbsentNumbers: absentNumbers,
      neededCount: absentIndices.length,
    });

    if (!plan) {
      setError("符合資格且未於本獎項中獎的人員不足，無法重抽");
      return;
    }

    const { replacements, rolledOver, nextRoundDrawn } = plan;

    clearTimers();
    setError("");
    const audioContext = getAudioContext();
    setIsDrawing(true);
    setRolling((current) => current.map((value, i) => (absentIndices.includes(i) ? true : value)));
    const startTimer = window.setTimeout(() => {
      const startedAt = performance.now();
      startRollingSound(audioContext, rollSoundBufferRef.current, 1800, mutedRef.current);
      const rollStep = () => {
        const progress = Math.min((performance.now() - startedAt) / 1800, 1);
        if (progress >= 1) {
          const replacementByIndex = new Map(
            absentIndices.map((slotIndex, replacementIndex) => [
              slotIndex,
              replacements[replacementIndex],
            ]),
          );
          const nextSlots = slots.map((number, i) => replacementByIndex.get(i) ?? number);
          const nextRound = rolledOver ? round + 1 : round;
          const nextDrawn = rolledOver
            ? nextRoundDrawn
            : [...new Set([...drawn, ...replacements])];
          const nextResults: DrawResults = {
            ...drawResults,
            [displayedPrize.id]: nextSlots.filter((number): number is number => number !== null),
          };
          const nextState: DrawState = {
            round: nextRound,
            drawn: nextDrawn,
            disqualified: nextDisqualified,
            completedPrizeIds,
            drawResults: nextResults,
          };

          setSlots(nextSlots);
          setRolling((current) =>
            current.map((value, i) => (absentIndices.includes(i) ? false : value)),
          );
          setRound(nextRound);
          setDrawn(nextDrawn);
          setDisqualified(nextDisqualified);
          setDrawResults(nextResults);
          setAbsentIndices([]);
          setIsDrawing(false);
          void persistDrawState(nextState);

          const remainingAfter = getRemainingPool(
            settings.participantCount,
            nextDrawn,
            nextDisqualified,
            participantNumbers,
          ).length;
          const stillPendingCounts = settings.prizes
            .filter((prize) => !completedPrizeIds.includes(prize.id))
            .map((prize) => prize.count);
          const totalPoolSize = participantNumbers
            ? participantNumbers.length
            : settings.participantCount;
          if (
            shouldPromptNextRound({
              remainingCount: remainingAfter,
              pendingPrizeCounts: stillPendingCounts,
              participantCount: totalPoolSize,
              disqualifiedCount: nextDisqualified.length,
            })
          ) {
            setRoundPrompt(true);
          }

          playCelebrationFanfare(audioContext, fanfareBufferRef.current, mutedRef.current);
          window.requestAnimationFrame(() => setCelebrationRun((current) => current + 1));
          return;
        }
        setSlots((current) =>
          current.map((number, i) =>
            absentIndices.includes(i) ? pickRandomDisplayNumber() : number,
          ),
        );
        if (!rollSoundBufferRef.current) {
          playRollTick(audioContext, progress, mutedRef.current);
        }
        const timer = window.setTimeout(rollStep, 45 + progress * 220);
        timerIds.current.push(timer);
      };
      rollStep();
    }, 0);
    timerIds.current.push(startTimer);
  }, [
    absentIndices,
    clearTimers,
    completedPrizeIds,
    displayedPrize,
    disqualified,
    drawResults,
    drawn,
    getAudioContext,
    isDrawing,
    participantNumbers,
    persistDrawState,
    pickRandomDisplayNumber,
    remaining,
    round,
    settings.participantCount,
    settings.prizes,
    slots,
  ]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select")) return;

      if (event.key === "Escape" && prizeMenuOpen) {
        event.preventDefault();
        setPrizeMenuOpen(false);
        return;
      }

      if (event.key === "m" || event.key === "M") {
        event.preventDefault();
        toggleMute();
        return;
      }

      if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        void toggleFullscreen();
        return;
      }

      if (roundPrompt) {
        if (event.code === "Enter") {
          event.preventDefault();
          beginNextRound();
        }
        return;
      }

      if (event.code === "Enter" && viewMode === "draw") {
        if (target?.closest("a, button, summary, .prize-menu")) return;
        event.preventDefault();
        if (absentIndices.length) {
          rerollAbsentWinners();
        } else {
          draw();
        }
        return;
      }

      if (event.code !== "Space") return;
      if (target?.closest("a, .prize-menu, .stage-toolbar")) return;

      if (viewMode === "welcome") {
        event.preventDefault();
        enterDrawView();
        return;
      }

      if (!isDrawing) {
        event.preventDefault();
        setViewMode("welcome");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    absentIndices.length,
    beginNextRound,
    draw,
    enterDrawView,
    isDrawing,
    prizeMenuOpen,
    rerollAbsentWinners,
    roundPrompt,
    toggleFullscreen,
    toggleMute,
    viewMode,
  ]);

  if (!settingsReady) {
    return (
      <main className="front-stage front-loading" aria-label="正在載入活動設定" aria-busy="true" />
    );
  }

  return (
    <main
      className={`front-stage ${viewMode === "welcome" ? "welcome-stage" : "draw-stage"}`}
      style={stageStyle}
      onClickCapture={(event) => {
        if (performance.now() >= suppressTouchClickUntilRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        suppressTouchClickUntilRef.current = 0;
      }}
      onPointerUp={(event) => {
        const target = event.target as HTMLElement;
        if (prizeMenuOpen && !target.closest(".prize-menu")) {
          event.preventDefault();
          setPrizeMenuOpen(false);
          return;
        }
        if (event.pointerType === "mouse" || roundPrompt) return;
        if (target.closest("button, a, .prize-menu, .stage-toolbar")) return;

        if (viewMode === "welcome") {
          event.preventDefault();
          suppressTouchClickUntilRef.current = performance.now() + 500;
          enterDrawView();
          return;
        }

        if (isDrawing) return;
        event.preventDefault();
        window.setTimeout(() => setViewMode("welcome"), 0);
      }}
    >
      <ConfettiBurst run={celebrationRun} durationMs={celebrationDurationMs} />
      {roundPrompt && (
        <div className="round-modal-backdrop" role="presentation">
          <section
            className="round-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="round-modal-title"
          >
            <span className="round-modal-star" aria-hidden="true">
              ✦
            </span>
            <p>第 {round} 輪所有人員均已抽畢</p>
            <h2 id="round-modal-title">即將進行下一輪抽獎</h2>
            {pendingSplitDraw ? (
              <p className="round-modal-note">
                本獎項尚餘 {pendingSplitDraw.totalCount - pendingSplitDraw.drawnSoFar.length}{" "}
                名待抽；所有符合資格人員將重新加入獎池
                {eligibleNextRoundCount >= pendingSplitDraw.totalCount
                  ? `（本獎項已抽出的 ${pendingSplitDraw.drawnSoFar.length} 人不重複中獎）`
                  : `（每輪依序續抽，直到 ${pendingSplitDraw.totalCount} 名全數抽畢）`}
              </p>
            ) : disqualified.length > 0 ? (
              <p className="round-modal-note">
                已排除 {disqualified.length} 位未出席號碼，共 {eligibleNextRoundCount} 位重新加入獎池
              </p>
            ) : (
              <p className="round-modal-note">所有人員將重新加入第 {round + 1} 輪獎池</p>
            )}
            <div className="round-modal-number">第 {round + 1} 輪</div>
            <button type="button" onClick={beginNextRound}>
              {pendingSplitDraw
                ? `開始第 ${round + 1} 輪，續抽剩餘 ${pendingSplitDraw.totalCount - pendingSplitDraw.drawnSoFar.length} 名`
                : `開始第 ${round + 1} 輪抽獎`}
            </button>
          </section>
        </div>
      )}

      <div className="stage-toolbar" role="toolbar" aria-label="現場控制列">
        <button
          type="button"
          className={`toolbar-button ${muted ? "is-active" : ""}`}
          onClick={toggleMute}
          aria-pressed={muted}
          title="切換靜音（快捷鍵 M）"
        >
          {muted ? "🔇 靜音" : "🔊 音效"}
        </button>
        {viewMode === "draw" && (
          <button
            type="button"
            className="toolbar-button"
            onClick={toggleDrawMode}
            disabled={isDrawing}
            title="切換開獎節奏（智慧：4名以上同步開獎／逐一：依序揭曉）"
          >
            {drawMode === "smart" ? "⚡ 智慧開獎" : "🎯 逐一開獎"}
          </button>
        )}
        <button
          type="button"
          className={`toolbar-button ${isFullscreen ? "is-active" : ""}`}
          onClick={() => void toggleFullscreen()}
          aria-pressed={isFullscreen}
          title="切換全螢幕（快捷鍵 F）"
        >
          {isFullscreen ? "✕ 離開全螢幕" : "⛶ 全螢幕"}
        </button>
      </div>

      <div className="light light-left" />
      <div className="light light-right" />

      {viewMode === "welcome" ? (
        <section className="show-panel welcome-panel" aria-label="餐會主畫面">
          <header className="event-header">
            <Link className="logo-admin-link" href="/admin" aria-label="開啟後台設定">
              {settings.logo ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img className="event-logo" src={settings.logo} alt="活動 Logo" />
              ) : (
                <PlaceholderLogo />
              )}
            </Link>
            <p className="event-kicker">YEAR END CELEBRATION</p>
            <h1>{settings.theme}</h1>
            <p className="mobile-tap-hint">輕觸畫面進入抽獎</p>
          </header>
        </section>
      ) : (
        <section className="show-panel draw-panel" aria-label="抽獎主畫面">
          <div className="prize-summary">
            <div>
              <span>本輪獎項</span>
              {displayedPrize ? (
                pendingPrizes.length > 1 || (!selectedPrize && pendingPrizes.length > 0) ? (
                  <div
                    ref={prizeMenuRef}
                    className={`prize-menu ${prizeMenuOpen ? "is-open" : ""} ${isDrawing ? "is-disabled" : ""}`}
                  >
                    <div className="prize-menu-header">
                      <PrizeName name={displayedPrize.name} />
                      <button
                        type="button"
                        className="prize-menu-chevron"
                        aria-label="展開待抽獎項選單"
                        aria-expanded={prizeMenuOpen}
                        aria-haspopup="listbox"
                        disabled={isDrawing}
                        onClick={() => setPrizeMenuOpen((open) => !open)}
                      >
                        <svg
                          viewBox="0 0 20 20"
                          width="16"
                          height="16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M5.5 7.75 10 12.25l4.5-4.5" />
                        </svg>
                      </button>
                    </div>
                    {prizeMenuOpen && (
                      <div className="prize-menu-options" role="listbox" aria-label="待抽獎項">
                        {pendingPrizes.map((prize) => (
                          <button
                            type="button"
                            role="option"
                            aria-selected={prize.id === selectedPrizeId}
                            onClick={() => choosePrize(prize.id)}
                            key={prize.id}
                          >
                            {prize.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <PrizeName name={displayedPrize.name} />
                )
              ) : (
                <strong>所有獎項已抽完</strong>
              )}
              {displayedPrize?.provider.trim() ? (
                <p className="prize-provider-front">
                  <span>獎項提供單位</span>
                  <strong>{displayedPrize.provider.trim()}</strong>
                </p>
              ) : null}
            </div>
            <div className="prize-count">
              <span>獎品數量</span>
              <strong>
                {displayedPrize ? displayedPrize.count : 0}
                <small> 名</small>
              </strong>
            </div>
          </div>

          <section
            className={`slot-area ${slots.length ? "has-results" : ""}`}
            aria-live="polite"
            aria-label="抽獎結果"
          >
            {!slots.length ? (
              <div className="slot-empty">
                <span className="star-stage" aria-hidden="true">
                  <span className="star-jump">✦</span>
                </span>
                <p>幸運兒即將揭曉</p>
              </div>
            ) : (
              <div
                className={`slot-grid result-columns-${Math.min(slots.length, 5)} result-size-${slots.length === 1 ? "single" : slots.length <= 5 ? "few" : slots.length <= 10 ? "medium" : "many"}`}
              >
                {slots.map((number, index) => {
                  const person =
                    number !== null && !rolling[index] ? participantMap.get(number) : undefined;
                  return (
                    <div
                      data-slot-index={index}
                      className={`slot-row ${number === null ? "waiting" : rolling[index] ? "rolling" : "stopped"} ${person ? "has-person" : ""}`}
                      key={index}
                    >
                      <span className="rank">{String(index + 1).padStart(2, "0")}</span>
                      <div className="slot-window">
                        <span>{number === null ? "" : String(number).padStart(3, "0")}</span>
                        {person && (
                          <em className="slot-person">
                            {person.department ? `${person.department} ` : ""}
                            {person.name}
                          </em>
                        )}
                      </div>
                      {number === null || rolling[index] ? (
                        <span className="winner-label">{rolling[index] ? "抽取中" : ""}</span>
                      ) : (
                        <button
                          type="button"
                          className={`winner-label absent-reroll-button ${absentIndices.includes(index) ? "is-confirming" : ""}`}
                          onClick={() => markAbsent(index)}
                        >
                          {absentIndices.includes(index) ? "未到重抽" : "得獎號碼"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {error && (
            <p className="front-error" role="alert">
              {error}
            </p>
          )}
          {syncWarning && !error && (
            <p className="front-error" role="status">
              {syncWarning}
            </p>
          )}
          <button
            className="main-draw-button"
            onClick={
              absentIndices.length
                ? rerollAbsentWinners
                : canEnterNextRoundForSelected
                  ? () => setRoundPrompt(true)
                  : draw
            }
            disabled={
              isDrawing ||
              !hasParticipants ||
              (absentIndices.length
                ? !canRerollAbsent
                : !selectedPrize || (remaining.length === 0 && !canEnterNextRoundForSelected))
            }
          >
            <span className="button-spark">✦</span>
            {!hasParticipants ? (
              "抽獎名單尚未匯入"
            ) : isDrawing ? (
              <WaveText text="幸運號碼滾動中" />
            ) : absentIndices.length ? (
              "得獎人員未出席，重新抽獎"
            ) : !selectedPrize ? (
              pendingPrizes.length ? (
                "請選擇下一個獎項"
              ) : (
                "所有獎項已抽完"
              )
            ) : canEnterNextRoundForSelected ? (
              `進入第 ${round + 1} 輪抽獎`
            ) : remaining.length ? (
              "開始抽獎"
            ) : (
              "所有號碼已抽完"
            )}
            <span className="button-spark">✦</span>
          </button>
          <footer className="front-footer">
            {!hasParticipants ? (
              <span>
                <strong>抽獎名單尚未匯入</strong>（請至後台匯入人員 Excel）
              </span>
            ) : (
              <>
                <span>
                  第 <strong>{round}</strong> 輪
                </span>
                <span>
                  尚餘 <strong>{remaining.length}</strong> 個號碼
                </span>
                <span>
                  尚餘 <strong>{pendingPrizes.length}</strong> 個獎項
                </span>
                {disqualified.length > 0 && (
                  <span>
                    未出席排除 <strong>{disqualified.length}</strong> 人
                  </span>
                )}
              </>
            )}
          </footer>
        </section>
      )}
    </main>
  );
}
