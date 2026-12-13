'use client';
// App-wide pointer effects: panels catch light under the pointer, and every tap leaves a ring.
import { useEffect, useRef, useState } from 'react';

export function useFx() {
  useEffect(() => {
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let lit: HTMLElement | null = null;

    const light = (e: PointerEvent) => {
      const card = (e.target as Element | null)?.closest?.<HTMLElement>('[data-slot="card"]') ?? null;
      if (lit && lit !== card) lit.style.setProperty('--spot', '0');
      lit = card;
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
      card.style.setProperty('--spot', '1');
    };
    const ping = (e: PointerEvent) => {
      light(e);
      if (still) return;
      const el = document.createElement('span');
      el.className = 'fx-ping';
      el.style.left = `${e.clientX}px`;
      el.style.top = `${e.clientY}px`;
      el.addEventListener('animationend', () => el.remove());
      document.body.appendChild(el);
    };
    const out = () => { lit?.style.setProperty('--spot', '0'); lit = null; };

    document.addEventListener('pointermove', light, { passive: true });
    document.addEventListener('pointerdown', ping, { passive: true });
    document.documentElement.addEventListener('pointerleave', out);
    return () => {
      document.removeEventListener('pointermove', light);
      document.removeEventListener('pointerdown', ping);
      document.documentElement.removeEventListener('pointerleave', out);
    };
  }, []);
}

/** Counts from the previous value to the new one; jumps straight there when motion is reduced. */
export function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;
    if (still) { setV(target); from.current = target; return; }
    const start = performance.now(), a = from.current;
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms), eased = 1 - (1 - k) ** 4;
      setV(Math.round(a + (target - a) * eased));
      if (k < 1) raf = requestAnimationFrame(step); else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}
