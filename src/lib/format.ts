/** Display formatting. Pure functions; the numbers come from the engine, never from a model. */

const formatters = new Map<number, Intl.NumberFormat>();

function numberFormat(digits: number): Intl.NumberFormat {
  let formatter = formatters.get(digits);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: digits });
    formatters.set(digits, formatter);
  }
  return formatter;
}

export function formatNumber(value: number, digits = 2): string {
  return Number.isFinite(value) ? numberFormat(digits).format(value) : "—";
}

export function formatPercent(ratio: number, digits = 1): string {
  return Number.isFinite(ratio) ? `${numberFormat(digits).format(ratio * 100)}%` : "—";
}

export function formatUsd(value: number): string {
  return `$${value.toFixed(Math.abs(value) < 1 ? 4 : 2)}`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  return `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(2)} MB`;
}
