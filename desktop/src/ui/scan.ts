import { useEffect, useRef } from 'react';

// A USB scanner is a very fast keyboard. This tells it apart from a person by speed, and reads the physical key instead of
// the letter, so scanning works whatever the Windows language is (an Arabic layout would turn letters into Arabic ones).
const MAX_GAP = 50;
const MIN_LENGTH = 6;
const SETTLE = 120;
const GS = '\x1d';

type Handler = (raw: string) => void;
const handlers: { current: Handler }[] = [];

const SYMBOLS: Record<string, [string, string]> = {
  Minus: ['-', '_'], Equal: ['=', '+'], Period: ['.', '>'], Comma: [',', '<'], Slash: ['/', '?'], Space: [' ', ' '], Semicolon: [';', ':'],
  Quote: ["'", '"'], BracketLeft: ['[', '{'], BracketRight: [']', '}'], Backslash: ['\\', '|'], Backquote: ['`', '~'],
  NumpadSubtract: ['-', '-'], NumpadDecimal: ['.', '.'], NumpadDivide: ['/', '/'], NumpadAdd: ['+', '+'], NumpadMultiply: ['*', '*'],
};
export function charOf(e: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey'>): string | null {
  if (e.ctrlKey) return e.code === 'BracketRight' ? GS : null; // how scanners send the separator inside a 2D code
  if (/^[\x21-\x7e]$/.test(e.key)) return e.key;
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1];
  if (digit && !e.shiftKey) return digit;
  const letter = /^Key([A-Z])$/.exec(e.code)?.[1];
  if (letter) return e.shiftKey ? letter : letter.toLowerCase();
  return SYMBOLS[e.code]?.[e.shiftKey ? 1 : 0] ?? null;
}

let text = '';
let last = 0;
let alt = '';
let field: { el: HTMLInputElement | HTMLTextAreaElement; value: string } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

function reset() { text = ''; alt = ''; field = null; clearTimeout(timer); }

/** Takes back the characters the scanner typed into whatever field had the cursor. */
function restoreField() {
  if (!field || !field.el.isConnected || field.el.value === field.value) return;
  const proto = field.el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field.el, field.value);
  field.el.dispatchEvent(new Event('input', { bubbles: true }));
}

function finish() {
  flushAlt();
  const raw = text;
  restoreField();
  reset();
  handlers[handlers.length - 1]?.current(raw);
}
function flushAlt() {
  if (alt) { const n = Number(alt); if (n > 0 && n < 127) text += String.fromCharCode(n); alt = ''; }
}

export function startScanner() {
  window.addEventListener('keydown', (e) => {
    if (['Shift', 'Control', 'CapsLock', 'NumLock'].includes(e.key)) return;
    if (e.key === 'Alt') { flushAlt(); return; }
    const gap = e.timeStamp - last;
    if (e.repeat || gap > MAX_GAP) reset();
    last = e.timeStamp;
    if (e.key === 'Enter' || e.key === 'Tab') {
      flushAlt();
      if (text.length >= MIN_LENGTH && handlers.length) {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish();
      } else reset();
      return;
    }
    if (!text && !alt) {
      const el = document.activeElement;
      field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? { el, value: el.value } : null;
    }
    // Some scanners type every character as Alt + its number on the keypad.
    const keypad = e.altKey ? /^Numpad(\d)$/.exec(e.code)?.[1] : undefined;
    if (keypad) { alt += keypad; return; }
    const c = charOf(e);
    if (c === null) return reset();
    text += c;
    // Scanners set up without an Enter at the end still work: nobody types ten characters this fast.
    clearTimeout(timer);
    if (text.length >= 8) timer = setTimeout(() => { if (handlers.length) finish(); }, SETTLE);
  }, true);
}

/** The most recently opened screen or dialog receives the scan. */
export function useScan(handler: Handler | null) {
  const ref = useRef<Handler>(() => {});
  ref.current = handler ?? (() => {});
  const on = handler !== null;
  useEffect(() => {
    if (!on) return;
    const entry = { get current() { return ref.current; } } as { current: Handler };
    handlers.push(entry);
    return () => { handlers.splice(handlers.indexOf(entry), 1); };
  }, [on]);
}
