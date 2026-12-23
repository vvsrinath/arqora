import React from 'react';

/** ISO-style projection method symbol: truncated-cone side view (trapezoid) + end view (concentric circles).
 *  First-angle and third-angle are mirror arrangements. Labelled in-app as "verify against your manual" —
 *  ARQORA never claims official compliance from this artwork alone. */
export default function ProjectionSymbol({ kind, width = 52 }: { kind: 'first' | 'third'; width?: number }) {
  const h = width * 0.42;
  const circles = (
    <g stroke="#111827" fill="none" strokeWidth="1.6">
      <circle cx="0" cy="0" r="8" />
      <circle cx="0" cy="0" r="4" />
    </g>
  );
  const trap = (flip: boolean) => (
    <polygon points={flip ? "-9,-8 9,-4.5 9,4.5 -9,8" : "-9,-4.5 9,-8 9,8 -9,4.5"} fill="none" stroke="#111827" strokeWidth="1.6" />
  );
  return (
    <svg width={width} height={h} viewBox="-26 -11 52 22" role="img" aria-label={`${kind}-angle projection symbol`}>
      {kind === 'third' ? (
        <><g transform="translate(-14,0)">{circles}</g><g transform="translate(13,0)">{trap(false)}</g></>
      ) : (
        <><g transform="translate(-13,0)">{trap(true)}</g><g transform="translate(14,0)">{circles}</g></>
      )}
    </svg>
  );
}
