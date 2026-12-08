"use client";

import { useEffect, useRef } from "react";

export function ConfettiBurst({ run, durationMs }: { run: number; durationMs: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!run) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const colors = ["#ffd65a", "#ff5364", "#4ee4c2", "#67a8ff", "#df77ff", "#fff3c4"];
    const isDesktop = window.innerWidth > 650;
    const duration = durationMs;
    const pieceCount = isDesktop ? 300 : 220;
    const pieces = Array.from({ length: pieceCount }, (_, index) => {
      const launcher = index % 5;
      const fromLeft = launcher < 2;
      const fromRight = launcher >= 2 && launcher < 4;
      const fromCenter = launcher === 4;
      return {
        launchAt: Math.random() * 720,
        x: fromLeft
          ? -16
          : fromRight
            ? window.innerWidth + 16
            : window.innerWidth * (0.28 + Math.random() * 0.44),
        y: fromCenter ? window.innerHeight + 20 : window.innerHeight * (0.72 + Math.random() * 0.2),
        vx: fromLeft
          ? 330 + Math.random() * 440
          : fromRight
            ? -(330 + Math.random() * 440)
            : (Math.random() - 0.5) * 520,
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
        context.globalAlpha =
          elapsed < duration - 900 ? 0.98 : Math.max(0, (duration - elapsed) / 900);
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
