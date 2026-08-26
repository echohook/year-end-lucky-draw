"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

type Prize = { id: string; name: string; count: number; provider: string };
type Settings = { theme: string; prizes: Prize[]; logo: string; background: string; participantCount: number };
type DrawResults = Record<string, number[]>;
const DEFAULTS: Settings = { theme: "璀璨之夜\n年度感恩尾牙", prizes: [{ id: "prize-1", name: "幸運大獎", count: 3, provider: "" }], logo: "", background: "", participantCount: 100 };
const ROLL_SOUND_URL = "https://assets.mixkit.co/active_storage/sfx/1932/1932-preview.mp3";
const CLASSICAL_FANFARE_URL = "https://assets.mixkit.co/active_storage/sfx/226/226-preview.mp3";

function randomNumber(total: number) { return Math.ceil(Math.random() * total); }
function shuffled(values: number[]) {
  const pool = [...values];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

function validNumbers(value: unknown, total: number) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((number): number is number => Number.isInteger(number) && number >= 1 && number <= total))];
}

function PrizeName({ name }: { name: string }) {
  const match = name.match(/^(.+?[：:])\s*(.+)$/);
  if (!match) return <strong className="prize-name"><span className="prize-name-text">{name}</span></strong>;
  return <strong className="prize-name"><span className="prize-name-prefix">{match[1]}</span><span className="prize-name-text">{match[2]}</span></strong>;
}

function WaveText({ text }: { text: string }) {
  const characters = [...text];
  return <span className="wave-text" aria-label={text}>{characters.map((character, index) => <span aria-hidden="true" style={{ animationDelay: `${(characters.length - 1 - index) * -0.12}s` }} key={`${character}-${index}`}>{character}</span>)}</span>;
}

function PlaceholderLogo() {
  return <div className="placeholder-logo" aria-label="預設活動 Logo"><span>LUCKY</span><strong>福</strong><small>YEAR END PARTY</small></div>;
}

let rollTickIndex = 0;

function playRollTick(context: AudioContext, progress: number) {
  const now = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const notes = [0, 4, 7, 12, 7, 4];
  const semitone = notes[rollTickIndex % notes.length];
  const baseFrequency = 430 - progress * 105;
  const frequency = baseFrequency * Math.pow(2, semitone / 12);
  oscillator.type = rollTickIndex % 3 === 2 ? "sine" : "triangle";
  oscillator.frequency.setValueAtTime(frequency, now);
  oscillator.frequency.exponentialRampToValueAtTime(frequency * (progress > 0.72 ? 0.96 : 1.035), now + 0.07);
  gain.gain.setValueAtTime(0.075 * (1 - progress * 0.3), now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(now); oscillator.stop(now + 0.08);
  rollTickIndex += 1;
}

function playFinalCheer(context: AudioContext) {
  const now = context.currentTime;
  const buffer = context.createBuffer(1, context.sampleRate * 2.3, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / data.length);
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const crowdGain = context.createGain();
  source.buffer = buffer; filter.type = "bandpass"; filter.frequency.value = 1150; filter.Q.value = 0.7;
  crowdGain.gain.setValueAtTime(0.0001, now); crowdGain.gain.exponentialRampToValueAtTime(0.19, now + 0.18); crowdGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.3);
  source.connect(filter).connect(crowdGain).connect(context.destination); source.start(now);
  [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
    const oscillator = context.createOscillator(); const gain = context.createGain();
    oscillator.type = "sine"; oscillator.frequency.setValueAtTime(frequency, now + index * 0.08);
    gain.gain.setValueAtTime(0.0001, now + index * 0.08); gain.gain.exponentialRampToValueAtTime(0.13, now + 0.08 + index * 0.08); gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.15 + index * 0.08);
    oscillator.connect(gain).connect(context.destination); oscillator.start(now + index * 0.08); oscillator.stop(now + 1.25 + index * 0.08);
  });
}

function playCelebrationFanfare(context: AudioContext, fanfare: AudioBuffer | null) {
  if (!fanfare) {
    playFinalCheer(context);
    return;
  }
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = fanfare;
  gain.gain.setValueAtTime(0.88, context.currentTime);
  source.connect(gain).connect(context.destination);
  source.start();
}

function startRollingSound(context: AudioContext, rollSound: AudioBuffer | null, duration: number) {
  if (!rollSound) return null;
  const source = context.createBufferSource();
  const gain = context.createGain();
  const now = context.currentTime;
  source.buffer = rollSound;
  source.loop = true;
  source.playbackRate.setValueAtTime(1.08, now);
  source.playbackRate.linearRampToValueAtTime(0.82, now + duration / 1000);
  gain.gain.setValueAtTime(0.58, now);
  gain.gain.setValueAtTime(0.58, now + Math.max(0, duration / 1000 - 0.18));
  gain.gain.linearRampToValueAtTime(0.0001, now + duration / 1000);
  source.connect(gain).connect(context.destination);
  source.start(now);
  source.stop(now + duration / 1000 + 0.02);
  return source;
}

function ConfettiBurst({ run, durationMs }: { run: number; durationMs: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!run) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const colors = ["#ffd65a", "#ff5364", "#4ee4c2", "#67a8ff", "#df77ff", "#fff3c4"];
    const isDesktop = window.innerWidth > 650;
    const duration = durationMs;
    const pieceCount = isDesktop ? 300 : 400;
    const pieces = Array.from({ length: pieceCount }, (_, index) => {
      const launcher = index % 5;
      const fromLeft = launcher < 2;
      const fromRight = launcher >= 2 && launcher < 4;
      const fromCenter = launcher === 4;
      return {
        launchAt: Math.random() * 720,
        x: fromLeft ? -16 : fromRight ? window.innerWidth + 16 : window.innerWidth * (0.28 + Math.random() * 0.44),
        y: fromCenter ? window.innerHeight + 20 : window.innerHeight * (0.72 + Math.random() * 0.2),
        vx: fromLeft ? 330 + Math.random() * 440 : fromRight ? -(330 + Math.random() * 440) : (Math.random() - 0.5) * 520,
        vy: -(450 + Math.random() * 470),
        gravity: 175 + Math.random() * 85,
        drag: 0.48 + Math.random() * 0.18,
        rotation: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 10,
        width: 7 + Math.random() * 9,
        height: 13 + Math.random() * 17,
        color: colors[index % colors.length],
        shape: index % 6,
      };
    });
    let frame = 0;
    const startedAt = performance.now();
    let previousAt = startedAt;
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * ratio;
      canvas.height = window.innerHeight * ratio;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const animate = (now: number) => {
      context.clearRect(0, 0, window.innerWidth, window.innerHeight);
      const elapsed = now - startedAt;
      const delta = Math.min((now - previousAt) / 1000, 0.034);
      previousAt = now;
      for (const piece of pieces) {
        if (elapsed < piece.launchAt) continue;
        piece.vx *= Math.exp(-piece.drag * delta);
        piece.vy += piece.gravity * delta;
        piece.x += piece.vx * delta;
        piece.y += piece.vy * delta;
        piece.rotation += piece.spin * delta;
        context.save();
        context.globalAlpha = elapsed < duration - 900 ? 0.98 : Math.max(0, (duration - elapsed) / 900);
        context.translate(piece.x, piece.y);
        context.rotate(piece.rotation);
        context.fillStyle = piece.color;
        if (piece.shape === 0) {
          context.beginPath();
          context.arc(0, 0, piece.width * 0.62, 0, Math.PI * 2);
          context.fill();
        } else if (piece.shape === 1) {
          context.fillRect(-piece.width / 2, -piece.height / 2, piece.width, 3);
          context.fillRect(piece.width / 2 - 3, -piece.height / 2, 3, piece.height);
        } else {
          context.fillRect(-piece.width / 2, -piece.height / 2, piece.width, piece.height);
        }
        context.restore();
      }
      if (elapsed < duration) frame = window.requestAnimationFrame(animate);
      else context.clearRect(0, 0, window.innerWidth, window.innerHeight);
    };
    frame = window.requestAnimationFrame(animate);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      context.clearRect(0, 0, window.innerWidth, window.innerHeight);
    };
  }, [durationMs, run]);

  return <canvas ref={canvasRef} className="confetti-canvas" aria-hidden="true" />;
}

export default function DrawPage() {
  const [settings, setSettings] = useState(DEFAULTS);
  const [drawn, setDrawn] = useState<number[]>([]);
  const [disqualified, setDisqualified] = useState<number[]>([]);
  const [slots, setSlots] = useState<(number | null)[]>([]);
  const [rolling, setRolling] = useState<boolean[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [error, setError] = useState("");
  const [selectedPrizeId, setSelectedPrizeId] = useState(DEFAULTS.prizes[0].id);
  const [completedPrizeIds, setCompletedPrizeIds] = useState<string[]>([]);
  const [drawResults, setDrawResults] = useState<DrawResults>({});
  const [celebrationRun, setCelebrationRun] = useState(0);
  const [celebrationDurationMs, setCelebrationDurationMs] = useState(8359);
  const [round, setRound] = useState(1);
  const [roundPrompt, setRoundPrompt] = useState(false);
  const [viewMode, setViewMode] = useState<"welcome" | "draw">("welcome");
  const [absentIndices, setAbsentIndices] = useState<number[]>([]);
  const [settingsReady, setSettingsReady] = useState(false);
  const timerIds = useRef<number[]>([]);
  const prizeMenuRef = useRef<HTMLDetailsElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const rollSoundBufferRef = useRef<AudioBuffer | null>(null);
  const classicalFanfareBufferRef = useRef<AudioBuffer | null>(null);
  const suppressTouchClickUntilRef = useRef(0);

  function getAudioContext() {
    const context = audioContextRef.current || new AudioContext();
    audioContextRef.current = context;
    if (context.state === "suspended") void context.resume();
    return context;
  }

  useEffect(() => () => { void audioContextRef.current?.close(); }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([ROLL_SOUND_URL, CLASSICAL_FANFARE_URL].map(async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Audio unavailable");
      return response.arrayBuffer();
    }))
      .then(async ([rollAudio, fanfareAudio]) => {
        const context = audioContextRef.current || new AudioContext();
        audioContextRef.current = context;
        const [rollSound, fanfare] = await Promise.all([
          context.decodeAudioData(rollAudio),
          context.decodeAudioData(fanfareAudio),
        ]);
        if (!cancelled) {
          rollSoundBufferRef.current = rollSound;
          classicalFanfareBufferRef.current = fanfare;
          setCelebrationDurationMs(Math.round(fanfare.duration * 1000));
        }
      })
      .catch(() => {
        rollSoundBufferRef.current = null;
        classicalFanfareBufferRef.current = null;
        setCelebrationDurationMs(2300);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const hydrate = window.setTimeout(async () => {
      try {
        const savedSettings = localStorage.getItem("lucky-draw-settings");
        const savedDrawn = localStorage.getItem("year-end-draw-numbers");
        const savedCompleted = localStorage.getItem("year-end-completed-prizes");
        const savedResults = localStorage.getItem("year-end-draw-results");
        const savedRound = localStorage.getItem("year-end-draw-round");
        const savedDisqualified = localStorage.getItem("year-end-disqualified-numbers");
        const response = await fetch("/api/settings", { cache: "no-store" });
        const database = response.ok ? await response.json() as { settings: Settings; initialized: boolean } : null;
        let hydratedPrizes = DEFAULTS.prizes;
        let hydratedParticipantCount = DEFAULTS.participantCount;
        if (database?.initialized || savedSettings) {
          const raw = database?.initialized ? database.settings : JSON.parse(savedSettings!);
          const prizes: Prize[] = Array.isArray(raw.prizes) && raw.prizes.length
            ? raw.prizes.map((prize: Partial<Prize>, index: number) => ({ id: prize.id || `prize-${index + 1}`, name: prize.name || "", count: prize.count || 1, provider: prize.provider || "" }))
            : [{ id: "prize-1", name: raw.prize || "幸運大獎", count: raw.count || 3, provider: "" }];
          const participantCount = Math.min(999, Math.max(1, Number(raw.participantCount) || DEFAULTS.participantCount));
          setSettings({ theme: raw.theme || DEFAULTS.theme, logo: raw.logo || "", background: raw.background || "", participantCount, prizes });
          setSelectedPrizeId(prizes[0].id);
          hydratedPrizes = prizes;
          hydratedParticipantCount = participantCount;
        }
        const activeIds = new Set(hydratedPrizes.map((prize) => prize.id));
        const completed = savedCompleted ? JSON.parse(savedCompleted) : [];
        const validCompleted = Array.isArray(completed) ? [...new Set(completed.filter((id): id is string => typeof id === "string" && activeIds.has(id)))] : [];
        let rawResults = savedResults ? JSON.parse(savedResults) as DrawResults : {};
        if (!savedResults && savedDrawn && validCompleted.length) {
          const legacyNumbers = validNumbers(JSON.parse(savedDrawn), hydratedParticipantCount);
          let offset = 0;
          rawResults = Object.fromEntries(validCompleted.map((id) => {
            const count = hydratedPrizes.find((prize) => prize.id === id)?.count || 0;
            const numbers = legacyNumbers.slice(offset, offset + count);
            offset += count;
            return [id, numbers];
          }));
        }
        const results = Object.fromEntries(validCompleted.map((id) => [id, validNumbers(rawResults[id], hydratedParticipantCount)]).filter(([, numbers]) => (numbers as number[]).length)) as DrawResults;
        const resultNumbers = validNumbers(Object.values(results).flat(), hydratedParticipantCount);
        setCompletedPrizeIds(validCompleted.filter((id) => Boolean(results[id]?.length)));
        setDrawResults(results);
        setDrawn(savedDrawn ? validNumbers(JSON.parse(savedDrawn), hydratedParticipantCount) : resultNumbers);
        setDisqualified(savedDisqualified ? validNumbers(JSON.parse(savedDisqualified), hydratedParticipantCount) : []);
        setRound(Math.max(1, Number(savedRound) || 1));
      } catch { setError("儲存資料讀取失敗，請到後台重新儲存設定"); }
      finally { setSettingsReady(true); }
    }, 0);
    return () => { window.clearTimeout(hydrate); timerIds.current.forEach(window.clearInterval); };
  }, []);

  useEffect(() => {
    const switchView = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat || roundPrompt) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("a, .prize-menu")) return;

      if (viewMode === "welcome") {
        event.preventDefault();
        const firstPending = settings.prizes.find((prize) => !completedPrizeIds.includes(prize.id));
        setSelectedPrizeId(firstPending?.id || "");
        setSlots([]);
        setRolling([]);
        setAbsentIndices([]);
        setError("");
        setCelebrationRun(0);
        setViewMode("draw");
        return;
      }

      if (!isDrawing) {
        event.preventDefault();
        setViewMode("welcome");
      }
    };
    window.addEventListener("keydown", switchView);
    return () => window.removeEventListener("keydown", switchView);
  }, [completedPrizeIds, isDrawing, roundPrompt, settings.prizes, slots.length, viewMode]);

  const remaining = useMemo(() => {
    const used = new Set([...drawn, ...disqualified]);
    return Array.from({ length: settings.participantCount }, (_, i) => i + 1).filter((n) => !used.has(n));
  }, [disqualified, drawn, settings.participantCount]);
  const completedPrizeSet = useMemo(() => new Set(completedPrizeIds), [completedPrizeIds]);
  const pendingPrizes = useMemo(() => settings.prizes.filter((prize) => !completedPrizeSet.has(prize.id)), [completedPrizeSet, settings.prizes]);
  const displayedPrize = useMemo(() => settings.prizes.find((prize) => prize.id === selectedPrizeId) || pendingPrizes[0], [pendingPrizes, selectedPrizeId, settings.prizes]);
  const selectedPrize = displayedPrize && !completedPrizeSet.has(displayedPrize.id) ? displayedPrize : undefined;
  const stageStyle = useMemo(() => settings.background ? { backgroundImage: `linear-gradient(rgba(36,3,7,.38),rgba(72,7,14,.52)),url(${settings.background})`, backgroundPosition: "center", backgroundSize: "cover" } : undefined, [settings.background]);

  function enterDrawView() {
    setSelectedPrizeId(pendingPrizes[0]?.id || "");
    setSlots([]);
    setRolling([]);
    setAbsentIndices([]);
    setError("");
    setCelebrationRun(0);
    setViewMode("draw");
  }

  function choosePrize(prizeId: string) {
    setSelectedPrizeId(prizeId);
    setSlots([]);
    setRolling([]);
    setError("");
    setCelebrationRun(0);
    setAbsentIndices([]);
    if (prizeMenuRef.current) prizeMenuRef.current.open = false;
  }

  function beginNextRound() {
    const nextRound = round + 1;
    setRound(nextRound);
    setDrawn([]);
    setSlots([]);
    setRolling([]);
    setError("");
    setRoundPrompt(false);
    if (pendingPrizes[0]) setSelectedPrizeId(pendingPrizes[0].id);
    localStorage.setItem("year-end-draw-round", String(nextRound));
    localStorage.setItem("year-end-draw-numbers", "[]");
  }

  function draw() {
    if (isDrawing || !selectedPrize) return;
    if (selectedPrize.count > remaining.length) {
      setError(`剩餘號碼只有 ${remaining.length} 個，請在後台調整獎品數量`);
      return;
    }
    const pool = shuffled(remaining);
    const audioContext = getAudioContext();
    const winners = pool.slice(0, selectedPrize.count);
    setError("");
    setCelebrationRun(0);
    setAbsentIndices([]);
    setIsDrawing(true);
    setSlots(Array.from({ length: selectedPrize.count }, () => null));
    setRolling(Array(selectedPrize.count).fill(false));
    const startWinner = (index: number) => {
      const winner = winners[index];
      const startTimer = window.setTimeout(() => {
        setRolling((current) => current.map((value, i) => i === index ? true : value));
        setSlots((current) => current.map((n, i) => i === index ? randomNumber(settings.participantCount) : n));
        const rollStartedAt = performance.now();
        const rollDuration = 2600;
        startRollingSound(audioContext, rollSoundBufferRef.current, rollDuration);

        const rollStep = () => {
          const progress = Math.min((performance.now() - rollStartedAt) / rollDuration, 1);
          if (progress >= 1) {
            setSlots((current) => current.map((n, i) => i === index ? winner : n));
            setRolling((current) => current.map((value, i) => i === index ? false : value));
            if (index < winners.length - 1) {
              startWinner(index + 1);
            } else {
              const next = [...drawn, ...winners];
              const completed = [...new Set([...completedPrizeIds, selectedPrize.id])];
              const nextResults = { ...drawResults, [selectedPrize.id]: winners };
              setDrawn(next); setCompletedPrizeIds(completed);
              setDrawResults(nextResults);
              localStorage.setItem("year-end-draw-numbers", JSON.stringify(next));
              localStorage.setItem("year-end-completed-prizes", JSON.stringify(completed));
              localStorage.setItem("year-end-draw-results", JSON.stringify(nextResults));
              setIsDrawing(false);
              const prizesStillPending = settings.prizes.some((prize) => prize.id !== selectedPrize.id && !completed.includes(prize.id));
              const roundPoolExhausted = new Set([...next, ...disqualified]).size === settings.participantCount;
              if (roundPoolExhausted && prizesStillPending) setRoundPrompt(true);
              playCelebrationFanfare(audioContext, classicalFanfareBufferRef.current);
              window.requestAnimationFrame(() => setCelebrationRun((current) => current + 1));
            }
            return;
          }

          setSlots((current) => current.map((n, i) => i === index ? randomNumber(settings.participantCount) : n));
          if (!rollSoundBufferRef.current) playRollTick(audioContext, progress);
          // Start with a rapid shuffle, then visibly decelerate before landing.
          const easedProgress = 1 - Math.pow(1 - progress, 3);
          const nextDelay = 35 + Math.pow(easedProgress, 3) * 465;
          const stepTimer = window.setTimeout(rollStep, nextDelay);
          timerIds.current.push(stepTimer);
        };

        rollStep();
      }, 0);
      timerIds.current.push(startTimer);
    };

    timerIds.current = [];
    startWinner(0);
  }

  function markAbsent(index: number) {
    if (isDrawing || slots[index] === null) return;
    setAbsentIndices((current) => current.includes(index) ? current.filter((value) => value !== index) : [...current, index]);
  }

  function rerollAbsentWinners() {
    if (isDrawing || !displayedPrize || absentIndices.length === 0) return;
    const replacements = shuffled(remaining).slice(0, absentIndices.length);
    if (replacements.length < absentIndices.length) {
      setError("沒有足夠的號碼可供重抽");
      return;
    }

    setError("");
    const audioContext = getAudioContext();
    setIsDrawing(true);
    setRolling((current) => current.map((value, i) => absentIndices.includes(i) ? true : value));
    const startTimer = window.setTimeout(() => {
      const startedAt = performance.now();
      startRollingSound(audioContext, rollSoundBufferRef.current, 1800);
      const rollStep = () => {
        const progress = Math.min((performance.now() - startedAt) / 1800, 1);
        if (progress >= 1) {
          const replacementByIndex = new Map(absentIndices.map((slotIndex, replacementIndex) => [slotIndex, replacements[replacementIndex]]));
          const absentNumbers = absentIndices.map((slotIndex) => slots[slotIndex]).filter((number): number is number => number !== null);
          const nextSlots = slots.map((number, i) => replacementByIndex.get(i) ?? number);
          const nextDrawn = [...drawn, ...replacements];
          const nextDisqualified = [...new Set([...disqualified, ...absentNumbers])];
          const nextResults = { ...drawResults, [displayedPrize.id]: nextSlots.filter((number): number is number => number !== null) };
          setSlots(nextSlots);
          setRolling((current) => current.map((value, i) => absentIndices.includes(i) ? false : value));
          setDrawn(nextDrawn);
          setDisqualified(nextDisqualified);
          setDrawResults(nextResults);
          setAbsentIndices([]);
          localStorage.setItem("year-end-draw-numbers", JSON.stringify(nextDrawn));
          localStorage.setItem("year-end-disqualified-numbers", JSON.stringify(nextDisqualified));
          localStorage.setItem("year-end-draw-results", JSON.stringify(nextResults));
          setIsDrawing(false);
          playCelebrationFanfare(audioContext, classicalFanfareBufferRef.current);
          window.requestAnimationFrame(() => setCelebrationRun((current) => current + 1));
          return;
        }
        setSlots((current) => current.map((number, i) => absentIndices.includes(i) ? randomNumber(settings.participantCount) : number));
        if (!rollSoundBufferRef.current) playRollTick(audioContext, progress);
        const timer = window.setTimeout(rollStep, 45 + progress * 220);
        timerIds.current.push(timer);
      };
      rollStep();
    }, 0);
    timerIds.current.push(startTimer);
  }

  if (!settingsReady) return <main className="front-stage front-loading" aria-label="正在載入活動設定" aria-busy="true" />;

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
        if (prizeMenuRef.current?.open && !target.closest(".prize-menu")) {
          event.preventDefault();
          prizeMenuRef.current.open = false;
          return;
        }
        if (event.pointerType === "mouse" || roundPrompt) return;
        if (target.closest("button, a, details, summary")) return;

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
      {roundPrompt && <div className="round-modal-backdrop" role="presentation"><section className="round-modal" role="dialog" aria-modal="true" aria-labelledby="round-modal-title"><span className="round-modal-star" aria-hidden="true">✦</span><p>第 {round} 輪抽獎完成</p><h2 id="round-modal-title">所有人員即將重新加入獎池</h2><div className="round-modal-number">第 {round + 1} 輪</div><button type="button" onClick={beginNextRound}>開始第 {round + 1} 輪抽獎</button></section></div>}
      <div className="light light-left" /><div className="light light-right" />
      {viewMode === "welcome" ? (
        <section className="show-panel welcome-panel" aria-label="餐會主畫面">
          <header className="event-header">
            <Link className="logo-admin-link" href="/admin" aria-label="開啟後台設定">
              {settings.logo ? <img className="event-logo" src={settings.logo} alt="活動 Logo" /> : <PlaceholderLogo />}{/* eslint-disable-line @next/next/no-img-element */}
            </Link>
            <p className="event-kicker">YEAR END CELEBRATION</p>
            <h1>{settings.theme}</h1>
            <p className="mobile-tap-hint">輕觸畫面進入抽獎</p>
          </header>
        </section>
      ) : (
      <section className="show-panel draw-panel" aria-label="抽獎主畫面">

        <div className="prize-summary">
          <div><span>本輪獎項</span>{displayedPrize ? ((pendingPrizes.length > 1 || (!selectedPrize && pendingPrizes.length > 0)) ? <details ref={prizeMenuRef} className={`prize-menu ${isDrawing ? "is-disabled" : ""}`}><summary onClick={(event) => { if (isDrawing) event.preventDefault(); }} aria-label="選擇待抽獎項"><PrizeName name={displayedPrize.name} /><span aria-hidden="true">⌄</span></summary><div className="prize-menu-options" role="listbox" aria-label="待抽獎項">{pendingPrizes.map((prize) => <button type="button" role="option" aria-selected={prize.id === selectedPrizeId} onClick={() => choosePrize(prize.id)} key={prize.id}>{prize.name}</button>)}</div></details> : <PrizeName name={displayedPrize.name} />) : <strong>所有獎項已抽完</strong>}{displayedPrize?.provider.trim() ? <p className="prize-provider-front"><span>獎項提供單位</span><strong>{displayedPrize.provider.trim()}</strong></p> : null}</div>
          <div className="prize-count"><span>獎品數量</span><strong>{displayedPrize ? displayedPrize.count : 0}<small> 名</small></strong></div>
        </div>

        <section className={`slot-area ${slots.length ? "has-results" : ""}`} aria-live="polite" aria-label="抽獎結果">
          {!slots.length ? <div className="slot-empty"><span className="star-stage" aria-hidden="true"><span className="star-jump">✦</span></span><p>幸運兒即將揭曉</p></div> : (
            <div className={`slot-grid result-columns-${Math.min(slots.length, 5)} result-size-${slots.length === 1 ? "single" : slots.length <= 5 ? "few" : slots.length <= 10 ? "medium" : "many"}`}>
              {slots.map((number, index) => (
                <div data-slot-index={index} className={`slot-row ${number === null ? "waiting" : rolling[index] ? "rolling" : "stopped"}`} key={index}>
                  <span className="rank">{String(index + 1).padStart(2, "0")}</span>
                  <div className="slot-window"><span>{number === null ? "" : String(number).padStart(3, "0")}</span></div>
                  {number === null || rolling[index] ? <span className="winner-label">{rolling[index] ? "抽取中" : ""}</span> : <button type="button" className={`winner-label absent-reroll-button ${absentIndices.includes(index) ? "is-confirming" : ""}`} onClick={() => markAbsent(index)}>{absentIndices.includes(index) ? "未到重抽" : "得獎號碼"}</button>}
                </div>
              ))}
            </div>
          )}
        </section>

        {error && <p className="front-error" role="alert">{error}</p>}
        <button className="main-draw-button" onClick={absentIndices.length ? rerollAbsentWinners : draw} disabled={isDrawing || (absentIndices.length ? remaining.length < absentIndices.length : remaining.length === 0 || !selectedPrize)}>
          <span className="button-spark">✦</span>{isDrawing ? <WaveText text="幸運號碼滾動中" /> : absentIndices.length ? "得獎人員未出席，重新抽獎" : !selectedPrize ? (pendingPrizes.length ? "請選擇下一個獎項" : "所有獎項已抽完") : remaining.length ? "開始抽獎" : "所有號碼已抽完"}<span className="button-spark">✦</span>
        </button>
        <footer className="front-footer"><span>第 <strong>{round}</strong> 輪</span><span>尚餘 <strong>{remaining.length}</strong> 個號碼</span><span>尚餘 <strong>{pendingPrizes.length}</strong> 個獎項</span></footer>
      </section>
      )}
    </main>
  );
}
