// Pure utility functions — no imports, no side effects.

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function formatDetailedTime(seconds) {
  if (!Number.isFinite(seconds)) return '0:00.0';
  const safe = Math.max(seconds, 0);
  const minutes = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${minutes}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function formatRulerTimecode(seconds, fps = 30) {
  if (!Number.isFinite(seconds)) return '00;00;00;00';
  const safe = Math.max(seconds, 0);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const wholeSeconds = Math.floor(safe % 60);
  const frames = Math.floor((safe % 1) * fps);
  return [hours, minutes, wholeSeconds, frames]
    .map((value) => String(value).padStart(2, '0'))
    .join(';');
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
