import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface Label {
  code: string;
  x: number;
  y: number;
  /** The element itself, outlined while the label is under the pointer. */
  box: { left: number; top: number; width: number; height: number };
}

const HEIGHT = 22;
const widthOf = (code: string) => code.length * 8 + 14;

/** Where each code goes: the first visible element that has it, without covering another label. */
function readLabels(): Label[] {
  const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
  const root: ParentNode = dialogs[dialogs.length - 1] ?? document;
  const header = document.querySelector('header.sticky');
  const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
  const seen = new Set<string>();
  const labels: Label[] = [];

  for (const el of root.querySelectorAll<Element>('[data-ref]')) {
    const code = el.getAttribute('data-ref')!;
    const box = el.getBoundingClientRect();
    if (seen.has(code) || box.width < 2 || box.height < 2) continue;
    if (el.closest('[aria-hidden="true"]')) continue;
    if (box.bottom < 0 || box.top > window.innerHeight) continue;
    // Content that scrolled under the menu
    if (root === document && header && !header.contains(el) && box.bottom < headerBottom + 8) continue;
    seen.add(code);

    const min = root === document && !header?.contains(el) ? headerBottom : 0;
    let x = Math.max(4, Math.min(window.innerWidth - widthOf(code) - 4, box.left - 6));
    let y = Math.max(min, Math.min(window.innerHeight - HEIGHT, box.top - 10));
    const hit = () =>
      labels.find(
        (other) => Math.abs(other.y - y) < HEIGHT && x < other.x + widthOf(other.code) + 2 && other.x < x + widthOf(code) + 2
      );
    for (let other = hit(), tries = 0; other && tries < 40; other = hit(), tries += 1) {
      x = other.x + widthOf(other.code) + 3;
      if (x + widthOf(code) > window.innerWidth) {
        x = Math.max(4, Math.min(box.left - 6, window.innerWidth - widthOf(code) - 4));
        y = other.y + HEIGHT + 1;
      }
    }
    labels.push({ code, x, y, box: { left: box.left, top: box.top, width: box.width, height: box.height } });
  }
  return labels;
}

/** Shows the code of each element, as listed in docs/MAPA_DE_ELEMENTOS.md. A click copies it. */
export function ReferenceOverlay() {
  const [labels, setLabels] = useState<Label[]>([]);
  const [copied, setCopied] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const outline = labels.find((label) => label.code === pointed)?.box;

  useEffect(() => {
    let last = '';
    const update = () => {
      const next = readLabels();
      const key = JSON.stringify(next);
      if (key === last) return;
      last = key;
      setLabels(next);
    };
    update();
    // Pages, windows and menus change without telling this layer
    const timer = window.setInterval(update, 200);
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 1200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return createPortal(
    <div data-testid="reference-overlay">
      {outline && (
        <div
          style={outline}
          className="pointer-events-none fixed z-[79] rounded-[4px] outline outline-2 outline-offset-2 outline-[var(--accent)]"
        />
      )}
      {labels.map(({ code, x, y }) => (
        <button
          key={code}
          type="button"
          tabIndex={-1}
          data-code={code}
          aria-label={`Copiar o código ${code}`}
          onPointerEnter={() => setPointed(code)}
          onPointerLeave={() => setPointed(null)}
          onClick={() => {
            void navigator.clipboard?.writeText(code).then(
              () => setCopied(code),
              () => undefined
            );
          }}
          style={{ left: x, top: y, width: widthOf(code), height: HEIGHT }}
          className="fixed z-[80] rounded-[5px] border border-[var(--bg-canvas)] bg-[var(--accent)] text-center text-xs font-semibold leading-none tabular-nums text-[var(--accent-text)] hover:z-[81] hover:scale-110"
        >
          {copied === code ? 'copiado' : code}
        </button>
      ))}
    </div>,
    document.body
  );
}
