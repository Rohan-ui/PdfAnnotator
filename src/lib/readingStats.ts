/**
 * Compute clamped 0-100 reading progress percentage from current and total pages.
 */
export function computeProgressPct(currentPage: number, totalPages: number): number {
  if (!Number.isFinite(totalPages) || totalPages <= 0) {
    return 0;
  }
  const clamped = Math.max(1, Math.min(totalPages, Math.round(currentPage)));
  return Math.min(100, Math.max(0, Math.round((clamped / totalPages) * 100)));
}

/**
 * Format accumulated reading duration in milliseconds for compact UI display.
 */
export function formatReadingDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return '0m';
  }
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes}m`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

/**
 * Format a past timestamp in milliseconds into a compact relative label.
 */
export function formatRelativeTime(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return 'Recently';
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) {
    return 'Just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin}m ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return `${diffHr}h ago`;
  }
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) {
    return 'Yesterday';
  }
  if (diffDays < 30) {
    return `${diffDays}d ago`;
  }
  return new Date(timestampMs).toLocaleDateString();
}

