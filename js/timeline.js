// Pixel/time conversions, selection state management, drag handling,
// and UI readout updates. All selection-related UI lives here to avoid
// circular imports (waveform and audio modules import from this module).
import { state, MIN_SEGMENT_SECONDS } from './state.js';
import { clamp, formatDetailedTime } from './helpers.js';
import { maybeSnapTimeToMeasure, updateSegmentSpanDraft } from './measures.js';
import {
  waveformZone, selection, playhead, seekRange, sourceRulerPlayhead,
  inMarkerText, outMarkerText, cutLengthText, timeText,
} from './elements.js';

// ── Coordinate helpers ────────────────────────────────────────────────────────

export function getDuration() {
  return state.audioBuffer?.duration || 0;
}

export function pixelsToTime(px) {
  const duration = getDuration();
  if (!duration) return 0;
  return clamp((px / state.waveformWidth) * duration, 0, duration);
}

export function timeToPixels(time) {
  const duration = getDuration();
  if (!duration) return 0;
  return clamp((time / duration) * state.waveformWidth, 0, state.waveformWidth);
}

// clientX → absolute pixel within the waveform canvas (accounts for scroll).
export function pointerXWithinWaveform(clientX) {
  const rect = waveformZone.getBoundingClientRect();
  return clamp(clientX - rect.left, 0, state.waveformWidth);
}

// ── Selection management ──────────────────────────────────────────────────────

export function setSelection(start, end) {
  const duration = getDuration();
  if (!duration) { state.selectionStart = 0; state.selectionEnd = 0; }
  else {
    const snappedStart = maybeSnapTimeToMeasure(Math.min(start, end));
    const snappedEnd = maybeSnapTimeToMeasure(Math.max(start, end));
    state.selectionStart = clamp(Math.min(snappedStart, snappedEnd), 0, duration);
    state.selectionEnd   = clamp(Math.max(snappedStart, snappedEnd), 0, duration);
    // Enforce minimum width
    if (state.selectionEnd - state.selectionStart < MIN_SEGMENT_SECONDS) {
      state.selectionEnd = clamp(state.selectionStart + MIN_SEGMENT_SECONDS, 0, duration);
      if (state.selectionEnd - state.selectionStart < MIN_SEGMENT_SECONDS) {
        state.selectionStart = clamp(state.selectionEnd - MIN_SEGMENT_SECONDS, 0, duration);
      }
    }
  }
  updateSelectionUI();
}

// ── UI readouts ───────────────────────────────────────────────────────────────

export function updateSelectionUI() {
  const left  = timeToPixels(state.selectionStart);
  const right = timeToPixels(state.selectionEnd);
  selection.style.left  = `${left}px`;
  selection.style.width = `${Math.max(right - left, 2)}px`;
  inMarkerText.textContent  = formatDetailedTime(state.selectionStart);
  outMarkerText.textContent = formatDetailedTime(state.selectionEnd);
  cutLengthText.textContent = `${Math.max(state.selectionEnd - state.selectionStart, 0).toFixed(2)}s`;
}

export function updateTransportUI() {
  if (!state.audioElement || !state.audioBuffer) {
    timeText.textContent  = '0:00.0 / 0:00.0';
    seekRange.value       = 0;
    playhead.style.left   = '0px';
    sourceRulerPlayhead.style.left = '0px';
    sourceRulerPlayhead.setAttribute('aria-valuenow', '0');
    return;
  }
  const current  = state.audioElement.currentTime || 0;
  const duration = state.audioElement.duration    || 0;
  const currentX = timeToPixels(current);
  seekRange.value     = duration ? (current / duration) * 100 : 0;
  playhead.style.left = `${currentX}px`;
  sourceRulerPlayhead.style.left = `${currentX}px`;
  sourceRulerPlayhead.setAttribute('aria-valuemin', '0');
  sourceRulerPlayhead.setAttribute('aria-valuemax', String(duration));
  sourceRulerPlayhead.setAttribute('aria-valuenow', String(current));
  timeText.textContent = `${formatDetailedTime(current)} / ${formatDetailedTime(duration)}`;
}

// ── Drag handlers ─────────────────────────────────────────────────────────────

export function beginDrag(mode, clientX) {
  state.dragMode               = mode;
  state.dragStartX             = pointerXWithinWaveform(clientX);
  state.dragStartSelectionStart = state.selectionStart;
  state.dragStartSelectionEnd   = state.selectionEnd;
  selection.classList.add('dragging');
}

export function handleDrag(clientX) {
  if (!state.dragMode || !state.audioBuffer) return;
  const duration = getDuration();

  if (state.dragMode === 'segment-span') {
    const dragEndTime = pixelsToTime(pointerXWithinWaveform(clientX));
    updateSegmentSpanDraft(dragEndTime);
    // Expand the selection visually to show the span being defined
    const { measureAnchor, segmentSpanEnd } = state.measureDraft;
    if (measureAnchor && segmentSpanEnd != null) {
      state.selectionStart = measureAnchor.start;
      state.selectionEnd = segmentSpanEnd;
      updateSelectionUI();
    }
    return;
  }

  if (state.dragMode === 'create') {
    // Clamped positions are fine for create — selection can't exceed waveform bounds
    setSelection(pixelsToTime(state.createAnchor), pixelsToTime(pointerXWithinWaveform(clientX)));
    return;
  }

  // For move/in/out, compute an unclamped delta so dragging left works correctly.
  // pixelsToTime() clamps to [0, duration] which would zero out negative deltas.
  const rawDeltaPx = (clientX - waveformZone.getBoundingClientRect().left) - state.dragStartX;
  const deltaTime  = (rawDeltaPx / state.waveformWidth) * duration;

  if (state.dragMode === 'move') {
    const width     = state.dragStartSelectionEnd - state.dragStartSelectionStart;
    const nextStart = clamp(state.dragStartSelectionStart + deltaTime, 0, duration - width);
    setSelection(nextStart, nextStart + width);
    return;
  }
  if (state.dragMode === 'in') {
    setSelection(state.dragStartSelectionStart + deltaTime, state.dragStartSelectionEnd);
    return;
  }
  if (state.dragMode === 'out') {
    setSelection(state.dragStartSelectionStart, state.dragStartSelectionEnd + deltaTime);
  }
}

export function endDrag() {
  if (state.dragMode === 'segment-span') {
    state.measureDraft.isDraggingSegmentSpan = false;
    // Keep the span state — preview persists until user creates or clears
  }
  state.dragMode = null;
  selection.classList.remove('dragging');
}
