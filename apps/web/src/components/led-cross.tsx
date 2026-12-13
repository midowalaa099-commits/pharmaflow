'use client';
// The pharmacy sign as an LED dot matrix: a slow wave runs through the cross, dots near the
// pointer light up and lean away, and a tap sends a ring of light across the grid.
import { useEffect, useRef } from 'react';

const RGB = '61, 245, 161'; // --primary

/** Is the cell at normalised (x, y) in -1..1 part of the cross? */
function inCross(x: number, y: number) {
  const arm = 0.27, reach = 0.82;
  return (Math.abs(x) < arm && Math.abs(y) < reach) || (Math.abs(y) < arm && Math.abs(x) < reach);
}

export function LedCross({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext?.('2d');
    if (!canvas || !ctx) return; // no canvas support (e.g. tests): render nothing

    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let w = 0, h = 0, dots: { x: number; y: number; lit: boolean; phase: number; size: number }[] = [];
    const pointer = { x: -1e4, y: -1e4, on: 0 };
    const rings: { x: number; y: number; t0: number }[] = [];
    let raf = 0;

    const layout = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width; h = r.height;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const size = Math.min(w, h) * 0.78, cx = w / 2, cy = h / 2;
      dots = [];
      const gap = Math.min(w, h) < 320 ? 9 : 16; // px between dot centres; denser on a small sign
      // centre the grid so the cross sits symmetrically on it
      const x0 = ((w % gap) + gap) / 2, y0 = ((h % gap) + gap) / 2;
      for (let y = y0; y < h; y += gap) for (let x = x0; x < w; x += gap) {
        const nx = (x - cx) / (size / 2), ny = (y - cy) / (size / 2);
        dots.push({ x, y, lit: inCross(nx, ny), phase: (nx + ny) * 1.6, size: gap / 16 });
      }
    };

    const draw = (now: number) => {
      const t = now / 1000;
      ctx.clearRect(0, 0, w, h);
      pointer.on += ((pointer.x > -1e3 ? 1 : 0) - pointer.on) * 0.08;
      for (let i = rings.length - 1; i >= 0; i--) if (t - rings[i].t0 > 1.6) rings.splice(i, 1);

      for (const d of dots) {
        const dx = d.x - pointer.x, dy = d.y - pointer.y;
        const near = Math.exp(-(dx * dx + dy * dy) / 9000) * pointer.on; // 0..1 near the pointer
        let ring = 0;
        for (const r of rings) {
          const radius = (t - r.t0) * 520, dist = Math.hypot(d.x - r.x, d.y - r.y);
          ring = Math.max(ring, Math.exp(-((dist - radius) ** 2) / 400) * (1 - (t - r.t0) / 1.6));
        }
        const wave = still ? 1 : 0.62 + 0.38 * Math.sin(t * 1.8 - d.phase);
        const a = Math.min(1, (d.lit ? 0.2 + 0.8 * wave : 0.07) + near * (d.lit ? 0.3 : 0.55) + ring * 0.9);
        // lit dots lean away from the pointer, like a sign you can push
        const push = d.lit ? near * 6 : 0, len = Math.hypot(dx, dy) || 1;
        const x = d.x + (dx / len) * push, y = d.y + (dy / len) * push;
        const r = (d.lit ? 2.6 : 1.6 + near * 1.4) * d.size;
        if (a > 0.35) { // halo
          ctx.fillStyle = `rgba(${RGB}, ${a * 0.16})`;
          ctx.beginPath(); ctx.arc(x, y, r * 2.8, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = `rgba(${RGB}, ${a})`;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
      if (!still) raf = requestAnimationFrame(draw);
    };

    const local = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const move = (e: PointerEvent) => Object.assign(pointer, local(e));
    const leave = () => { pointer.x = pointer.y = -1e4; };
    const down = (e: PointerEvent) => { const p = local(e); rings.push({ ...p, t0: performance.now() / 1000 }); move(e); };

    layout();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { layout(); if (still) draw(0); });
    ro?.observe(canvas);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerleave', leave);
    canvas.addEventListener('pointerdown', down);
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf); ro?.disconnect();
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('pointerdown', down);
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className={className} />;
}
