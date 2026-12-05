export type PaybackLabelPosition = 'insideTopRight' | 'insideTopLeft';

/**
 * Which side of the payback marker its label sits on, always inside the plot.
 * Recharts names the corner of the text box that sits on the line, so
 * `insideTopLeft` puts the label to the right of it. A marker in the last quarter
 * of the horizon flips it left so it never runs off the right axis. A centred
 * label (recharts' default) straddles the line and, at month 1, lands on the
 * y-axis tick labels.
 */
export function paybackLabelPosition(markerIndex: number, horizon: number): PaybackLabelPosition {
  const last = Math.max(1, horizon - 1);
  return markerIndex / last > 0.75 ? 'insideTopRight' : 'insideTopLeft';
}
