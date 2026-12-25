import { state, MIN_SEGMENT_SECONDS } from './state.js';
import { formatDetailedTime, escapeHtml } from './helpers.js';
import {
  measureRuler, measureOverlay, segmentOverlay,
  activeMeasureAnchor, measureAnchorDraft, measureLengthAnchorDraft,
  measureAnchorSummary,
  measureAnchorText, measureLengthAnchorText, measureLengthText,
  segmentLengthMeasuresInput, segmentLengthMeasuresText, measureDraftStatusText,
  measureLengthControls, measureLengthPresetGroup, customMeasureLengthWrap,
  measureCountText, measureSegmentCountText, activeMeasureSegmentText,
  measureSegmentList, measureSegmentEmptyState,
  setMeasureAnchorBtn,
  createMeasureSegmentBtn, clearMeasureDraftBtn, clearMeasureGridBtn,
  snapToMeasuresToggle, showMeasureNumbersToggle, showSegmentBoundariesToggle,
  segmentDraftOverlay, autoCalculateLengthToggle,
} from './elements.js';
import {
  createDefaultMetadata, getDefaultMeasureSegmentName, getMetadataSummary,
  renderMetadataEditor, setMetadataTarget,
} from './metadata.js';

const SNAP_THRESHOLD_SECONDS = 0.08;
const MUSICAL_COUNTS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
const SNAP_TOLERANCE = 0.18;

function nearestMusicalCount(raw) {
  return MUSICAL_COUNTS.reduce((best, n) =>
    Math.abs(n - raw) < Math.abs(best - raw) ? n : best,
  );
}

function getDuration() {
  return state.audioBuffer?.duration || 0;
}

function timeToPixels(time) {
  const duration = getDuration();
  if (!duration) return 0;
  return (time / duration) * state.waveformWidth;
}

function getSelectionRange() {
  const start = Math.min(state.selectionStart, state.selectionEnd);
  const end = Math.max(state.selectionStart, state.selectionEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (end - start < MIN_SEGMENT_SECONDS) return null;
  return { start, end };
}

function clearNode(node) {
  node.replaceChildren();
}

function formatRange(range) {
  if (!range) return '—';
  return `${formatDetailedTime(range.start)} → ${formatDetailedTime(range.end)}`;
}

function nextMeasureSegmentId() {
  const id = `measure-${state.measureGrid.segmentIdCounter}`;
  state.measureGrid.segmentIdCounter += 1;
  return id;
}

function getMeasureBoundaries() {
  const boundaries = new Set();
  for (const measure of state.measureGrid.measures) {
    boundaries.add(measure.start);
    boundaries.add(measure.end);
  }
  return [...boundaries].sort((a, b) => a - b);
}

export function findNearestMeasureBoundary(time) {
  const boundaries = getMeasureBoundaries();
  if (!boundaries.length) return null;

  let best = boundaries[0];
  let bestDistance = Math.abs(best - time);

  for (let index = 1; index < boundaries.length; index += 1) {
    const candidate = boundaries[index];
    const distance = Math.abs(candidate - time);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }

  return best;
}

export function maybeSnapTimeToMeasure(time) {
  if (!state.measureGrid.snapToMeasures) return time;
  const nearest = findNearestMeasureBoundary(time);
  if (nearest == null) return time;
  return Math.abs(nearest - time) <= SNAP_THRESHOLD_SECONDS ? nearest : time;
}

export function findNearestMeasure(time) {
  let best = null;
  let bestDistance = Infinity;

  for (const measure of state.measureGrid.measures) {
    const distance = Math.abs(measure.start - time);
    if (distance < bestDistance) {
      best = measure;
      bestDistance = distance;
    }
  }

  return best;
}

export function inferStartMeasureIndex(anchorStart) {
  return findNearestMeasure(anchorStart)?.index ?? 1;
}

function clearSpanDraft() {
  state.measureDraft.segmentSpanEnd = null;
  state.measureDraft.inferredMeasureCount = null;
  state.measureDraft.correctedMeasureDuration = null;
  state.measureDraft.rawMeasureCount = null;
  state.measureDraft.isDraggingSegmentSpan = false;
  state.measureDraft.editingSegmentId = null;
}

export function setMeasureAnchorFromSelection() {
  const range = getSelectionRange();
  if (!range) return false;
  state.measureDraft.measureAnchor = range;
  clearSpanDraft();
  renderAllMeasureUI();
  return true;
}

export function setSegmentLengthMeasures(value) {
  const nextValue = Number.parseInt(value, 10);
  state.measureDraft.segmentLengthMeasures = Number.isFinite(nextValue)
    ? Math.max(1, Math.min(nextValue, 128))
    : 8;
  renderAllMeasureUI();
  return state.measureDraft.segmentLengthMeasures;
}

export function setAutoCalculateLength(enabled) {
  state.measureDraft.autoCalculateLength = enabled;
  renderAllMeasureUI();
}

export function clearMeasureDraft() {
  state.measureDraft.measureAnchor = null;
  clearSpanDraft();
  renderAllMeasureUI();
}

// Called by timeline.js during segment-span drag
export function updateSegmentSpanDraft(draggedEndTime) {
  const anchor = state.measureDraft.measureAnchor;
  if (!anchor) return;

  const minEnd = anchor.end;
  const spanEnd = Math.max(draggedEndTime, minEnd);
  const spanDuration = spanEnd - anchor.start;
  const anchorDuration = anchor.end - anchor.start;
  const rawCount = spanDuration / anchorDuration;

  let count;
  if (state.measureDraft.autoCalculateLength) {
    count = nearestMusicalCount(rawCount);
  } else {
    count = state.measureDraft.segmentLengthMeasures;
  }
  // Cap at 128
  count = Math.min(count, 128);

  state.measureDraft.segmentSpanEnd = spanEnd;
  state.measureDraft.inferredMeasureCount = count;
  state.measureDraft.correctedMeasureDuration = spanDuration / count;
  state.measureDraft.rawMeasureCount = rawCount;

  renderAllMeasureUI();
}

export function insertMeasureSegment(segment) {
  state.measureGrid.segments.push(segment);
  state.measureGrid.segments.sort((left, right) => left.regionStart - right.regionStart);

  const duration = getDuration();
  for (let index = 0; index < state.measureGrid.segments.length; index += 1) {
    const current = state.measureGrid.segments[index];
    const next = state.measureGrid.segments[index + 1];
    current.regionEnd = next ? next.regionStart : duration;
  }

  state.measureGrid.activeSegmentId = segment.id;
  setMetadataTarget('measure', segment.id);
}

// Index-based generation — no accumulation drift.
// Uses segment.measureDuration (computed at creation from the drag span),
// NOT regionEnd, because regionEnd is adjusted to the next segment boundary.
export function generateMeasuresForSegment(segment) {
  const measures = [];
  const count = Math.max(segment.segmentLengthMeasures, 1);
  const measureDuration = segment.measureDuration;

  for (let i = 0; i < count; i += 1) {
    const start = segment.regionStart + (i * measureDuration);
    const end = segment.regionStart + ((i + 1) * measureDuration);
    measures.push({
      id: `${segment.id}_${segment.startMeasureIndex + i}`,
      index: segment.startMeasureIndex + i,
      segmentId: segment.id,
      start,
      end,
      source: i === 0 ? 'anchor' : 'generated',
    });
  }

  return measures;
}

export function regenerateMeasureGrid() {
  const measures = [];

  for (const segment of state.measureGrid.segments) {
    measures.push(...generateMeasuresForSegment(segment));
  }

  state.measureGrid.measures = measures;
  renderAllMeasureUI();
}

export function createMeasureSegmentFromDraft() {
  const { measureAnchor, segmentLengthMeasures, segmentSpanEnd, inferredMeasureCount, autoCalculateLength, editingSegmentId } = state.measureDraft;
  if (!measureAnchor) return false;

  const anchorDuration = measureAnchor.end - measureAnchor.start;
  if (anchorDuration <= 0) return false;

  let effectiveCount, measureDuration;

  if (segmentSpanEnd !== null) {
    effectiveCount = autoCalculateLength
      ? (inferredMeasureCount ?? segmentLengthMeasures)
      : segmentLengthMeasures;
    measureDuration = (segmentSpanEnd - measureAnchor.start) / effectiveCount;
  } else {
    effectiveCount = segmentLengthMeasures;
    measureDuration = anchorDuration;
  }

  const startMeasureIndex = inferStartMeasureIndex(measureAnchor.start);
  const lastMeasureIndex = startMeasureIndex + effectiveCount - 1;
  const label = `M${startMeasureIndex}-M${lastMeasureIndex}`;

  if (editingSegmentId) {
    // Update existing segment in place
    const seg = state.measureGrid.segments.find((s) => s.id === editingSegmentId);
    if (seg) {
      seg.measureAnchor = { ...measureAnchor };
      seg.measureDuration = measureDuration;
      seg.segmentLengthMeasures = effectiveCount;
      seg.startMeasureIndex = startMeasureIndex;
      seg.regionStart = measureAnchor.start;
    }
    // Re-sort and recalculate regionEnd for all segments
    state.measureGrid.segments.sort((a, b) => a.regionStart - b.regionStart);
    const duration = getDuration();
    for (let i = 0; i < state.measureGrid.segments.length; i += 1) {
      const current = state.measureGrid.segments[i];
      const next = state.measureGrid.segments[i + 1];
      current.regionEnd = next ? next.regionStart : duration;
    }
    state.measureGrid.activeSegmentId = editingSegmentId;
    state.measureGrid.lastCreatedSegmentLabel = label;
    clearMeasureDraft();
    regenerateMeasureGrid();
    return true;
  }

  // Insert new segment
  insertMeasureSegment({
    id: nextMeasureSegmentId(),
    name: getDefaultMeasureSegmentName(state.measureGrid.segments.length),
    startMeasureIndex,
    measureAnchor: { ...measureAnchor },
    measureDuration,
    segmentLengthMeasures: effectiveCount,
    regionStart: measureAnchor.start,
    regionEnd: measureAnchor.start + (measureDuration * effectiveCount),
    metadata: createDefaultMetadata(),
  });
  state.measureGrid.lastCreatedSegmentLabel = label;

  clearMeasureDraft();
  regenerateMeasureGrid();
  return true;
}

export function clearMeasureGrid() {
  state.measureGrid.segments = [];
  state.measureGrid.measures = [];
  state.measureGrid.activeSegmentId = null;
  state.measureGrid.lastCreatedSegmentLabel = '';
  state.measureGrid.segmentIdCounter = 1;
  clearMeasureDraft();
  renderAllMeasureUI();
}

export function resetMeasureGrid() {
  state.measureGrid.segments = [];
  state.measureGrid.measures = [];
  state.measureGrid.activeSegmentId = null;
  state.measureGrid.lastCreatedSegmentLabel = '';
  state.measureGrid.segmentIdCounter = 1;
  state.measureGrid.snapToMeasures = false;
  state.measureGrid.showMeasureNumbers = true;
  state.measureGrid.showSegmentBoundaries = true;
  state.measureDraft.measureAnchor = null;
  state.measureDraft.segmentLengthMeasures = 8;
  state.measureDraft.autoCalculateLength = true;
  clearSpanDraft(); // also clears editingSegmentId
  renderAllMeasureUI();
}

export function jumpToMeasureSegment(segmentId) {
  const segment = state.measureGrid.segments.find((item) => item.id === segmentId);
  if (!segment) return false;

  state.measureGrid.activeSegmentId = segment.id;
  setMetadataTarget('measure', segment.id);
  state.selectionStart = segment.measureAnchor.start;
  state.selectionEnd = segment.measureAnchor.end;

  if (state.audioElement) {
    state.audioElement.currentTime = segment.measureAnchor.start;
  }

  renderAllMeasureUI();
  return true;
}

export function editMeasureSegment(segmentId) {
  const segment = state.measureGrid.segments.find((item) => item.id === segmentId);
  if (!segment) return false;

  const spanEnd = segment.regionStart + (segment.measureDuration * segment.segmentLengthMeasures);

  state.measureDraft.measureAnchor = { ...segment.measureAnchor };
  state.measureDraft.segmentSpanEnd = spanEnd;
  state.measureDraft.inferredMeasureCount = segment.segmentLengthMeasures;
  state.measureDraft.correctedMeasureDuration = segment.measureDuration;
  state.measureDraft.rawMeasureCount = segment.segmentLengthMeasures;
  state.measureDraft.isDraggingSegmentSpan = false;
  state.measureDraft.editingSegmentId = segmentId;
  state.measureGrid.activeSegmentId = segmentId;

  // Expand selection to show the full segment span
  state.selectionStart = segment.measureAnchor.start;
  state.selectionEnd = spanEnd;

  renderAllMeasureUI();
  return true;
}

export function deleteMeasureSegment(segmentId) {
  const before = state.measureGrid.segments.length;
  state.measureGrid.segments = state.measureGrid.segments.filter((segment) => segment.id !== segmentId);
  if (state.measureGrid.activeSegmentId === segmentId) {
    state.measureGrid.activeSegmentId = state.measureGrid.segments.at(-1)?.id ?? null;
  }
  if (state.measureGrid.segments.length === before) return false;
  regenerateMeasureGrid();
  return true;
}

export function setSnapToMeasures(enabled) {
  state.measureGrid.snapToMeasures = enabled;
  renderMeasureOptions();
}

export function setShowMeasureNumbers(enabled) {
  state.measureGrid.showMeasureNumbers = enabled;
  renderAllMeasureUI();
}

export function setShowSegmentBoundaries(enabled) {
  state.measureGrid.showSegmentBoundaries = enabled;
  renderAllMeasureUI();
}

function renderAnchorRange(element, range) {
  if (!range) {
    element.hidden = true;
    return;
  }

  const left = timeToPixels(range.start);
  const width = Math.max(timeToPixels(range.end) - left, 2);
  element.hidden = false;
  element.style.left = `${left}px`;
  element.style.width = `${width}px`;
}

function renderDraftAnchors() {
  const activeSegment = state.measureGrid.segments.find((segment) => segment.id === state.measureGrid.activeSegmentId);
  renderAnchorRange(activeMeasureAnchor, activeSegment?.measureAnchor ?? null);
  renderAnchorRange(measureAnchorDraft, state.measureDraft.measureAnchor);
  renderAnchorRange(measureLengthAnchorDraft, null);
}

function renderMeasureOverlay() {
  clearNode(measureOverlay);

  for (const measure of state.measureGrid.measures) {
    const line = document.createElement('div');
    line.className = 'measure-line';
    if (measure.index % 4 === 1) {
      line.classList.add('measure-line-strong');
    }
    line.style.left = `${timeToPixels(measure.start)}px`;
    measureOverlay.appendChild(line);
  }
}

function renderSegmentOverlay() {
  clearNode(segmentOverlay);
  if (!state.measureGrid.showSegmentBoundaries) return;

  for (const segment of state.measureGrid.segments) {
    const line = document.createElement('div');
    line.className = 'segment-line';
    if (segment.id === state.measureGrid.activeSegmentId) {
      line.classList.add('segment-line-active');
    }
    line.dataset.label = `M${segment.startMeasureIndex}`;
    line.style.left = `${timeToPixels(segment.regionStart)}px`;
    segmentOverlay.appendChild(line);
  }
}

function renderMeasureRuler() {
  clearNode(measureRuler);
  const showNumbers = state.measureGrid.showMeasureNumbers;

  for (const measure of state.measureGrid.measures) {
    const left = timeToPixels(measure.start);
    const tick = document.createElement('div');
    tick.className = 'measure-ruler-mark';
    if (measure.index % 4 === 1) {
      tick.classList.add('measure-ruler-mark-strong');
    }
    tick.style.left = `${left}px`;
    measureRuler.appendChild(tick);

    if (!showNumbers) continue;

    const label = document.createElement('div');
    label.className = 'measure-ruler-label';
    label.style.left = `${left}px`;
    label.textContent = `M${measure.index}`;
    measureRuler.appendChild(label);
  }
}

function getLabelStep(pixelsPerMeasure) {
  if (pixelsPerMeasure < 36) return 4;
  if (pixelsPerMeasure < 60) return 2;
  return 1;
}

function renderSegmentDraftOverlay() {
  clearNode(segmentDraftOverlay);

  const { measureAnchor, segmentSpanEnd, inferredMeasureCount, correctedMeasureDuration, rawMeasureCount, isDraggingSegmentSpan } = state.measureDraft;
  if (!measureAnchor || segmentSpanEnd === null) return;

  const count = inferredMeasureCount ?? 0;
  if (count <= 0 || !correctedMeasureDuration) return;

  const isNearSnap = rawMeasureCount != null &&
    Math.abs(rawMeasureCount - count) <= SNAP_TOLERANCE;

  // Ghost span background
  const spanEl = document.createElement('div');
  spanEl.className = 'segment-draft-span' + (isNearSnap ? ' snapped' : '');
  const spanLeft = timeToPixels(measureAnchor.start);
  const spanWidth = Math.max(timeToPixels(segmentSpanEnd) - spanLeft, 0);
  spanEl.style.left = `${spanLeft}px`;
  spanEl.style.width = `${spanWidth}px`;
  segmentDraftOverlay.appendChild(spanEl);

  // Internal measure lines
  const pixelsPerMeasure = timeToPixels(correctedMeasureDuration);
  const labelStep = getLabelStep(pixelsPerMeasure);

  for (let i = 1; i < count; i += 1) {
    const lineTime = measureAnchor.start + (i * correctedMeasureDuration);
    const line = document.createElement('div');
    line.className = 'segment-draft-line' + (isNearSnap ? ' strong' : '');
    line.style.left = `${timeToPixels(lineTime)}px`;
    segmentDraftOverlay.appendChild(line);

    if (i % labelStep === 0) {
      const lbl = document.createElement('div');
      lbl.className = 'segment-draft-label';
      lbl.style.left = `${timeToPixels(lineTime)}px`;
      lbl.textContent = `M${i + 1}`;
      segmentDraftOverlay.appendChild(lbl);
    }
  }

  // End boundary marker
  const endEl = document.createElement('div');
  endEl.className = 'segment-draft-end';
  endEl.style.left = `${timeToPixels(segmentSpanEnd)}px`;
  segmentDraftOverlay.appendChild(endEl);
}

function renderMeasureDraftPanel() {
  const hasAudio = Boolean(state.audioBuffer);
  const hasMeasureAnchor = Boolean(state.measureDraft.measureAnchor);
  const { segmentSpanEnd, inferredMeasureCount, correctedMeasureDuration, rawMeasureCount, isDraggingSegmentSpan, autoCalculateLength } = state.measureDraft;
  const hasSpan = segmentSpanEnd !== null;
  const measureDuration = hasMeasureAnchor
    ? state.measureDraft.measureAnchor.end - state.measureDraft.measureAnchor.start
    : null;
  const segmentLengthMeasures = hasSpan && autoCalculateLength
    ? (inferredMeasureCount ?? state.measureDraft.segmentLengthMeasures)
    : state.measureDraft.segmentLengthMeasures;
  const presetLengths = new Set([4, 8, 16, 32]);
  const usesCustomLength = !presetLengths.has(state.measureDraft.segmentLengthMeasures);

  measureAnchorSummary.hidden = !hasMeasureAnchor;
  measureLengthControls.hidden = !hasMeasureAnchor;
  customMeasureLengthWrap.hidden = !usesCustomLength;

  measureAnchorText.textContent = formatRange(state.measureDraft.measureAnchor);
  measureLengthAnchorText.textContent = hasMeasureAnchor
    ? `M1 ${formatDetailedTime(state.measureDraft.measureAnchor.start)} → ${formatDetailedTime(state.measureDraft.measureAnchor.end)}`
    : '—';
  measureLengthText.textContent = measureDuration != null
    ? `${measureDuration.toFixed(2)}s`
    : '—';
  segmentLengthMeasuresInput.value = String(state.measureDraft.segmentLengthMeasures);
  segmentLengthMeasuresText.textContent = hasSpan && autoCalculateLength
    ? `Auto-calculated: ${segmentLengthMeasures} measures from drag.`
    : hasMeasureAnchor
      ? `Creates M1 through M${segmentLengthMeasures} from this anchor.`
      : `Creates M1 through M${segmentLengthMeasures} once an anchor is set.`;

  // Status text
  if (!hasAudio) {
    measureDraftStatusText.textContent = 'Load a track, then select a true measure on the waveform.';
  } else if (!hasMeasureAnchor && state.measureGrid.lastCreatedSegmentLabel) {
    measureDraftStatusText.textContent = `Created ${state.measureGrid.lastCreatedSegmentLabel}. Select another measure to keep building.`;
  } else if (!hasMeasureAnchor) {
    measureDraftStatusText.textContent = 'Select a measure → set anchor.';
  } else if (!hasSpan) {
    const isEditing = Boolean(state.measureDraft.editingSegmentId);
    measureDraftStatusText.textContent = isEditing
      ? 'Editing — drag the right handle to redefine the span.'
      : 'Anchor set. Drag the right handle to define the segment span.';
  } else if (isDraggingSegmentSpan) {
    const isNearSnap = rawMeasureCount != null &&
      Math.abs(rawMeasureCount - (inferredMeasureCount ?? 0)) <= SNAP_TOLERANCE;
    if (isNearSnap) {
      measureDraftStatusText.textContent =
        `${inferredMeasureCount} measures · ${correctedMeasureDuration.toFixed(3)}s each`;
    } else {
      measureDraftStatusText.textContent =
        `~${rawMeasureCount.toFixed(1)} measures → snapping to ${inferredMeasureCount}`;
    }
  } else {
    // Span defined, not dragging
    measureDraftStatusText.textContent =
      `${inferredMeasureCount} measures · ${correctedMeasureDuration.toFixed(3)}s each — click Create to commit.`;
  }

  const isEditing = Boolean(state.measureDraft.editingSegmentId);

  setMeasureAnchorBtn.disabled = !hasAudio || isEditing;
  setMeasureAnchorBtn.textContent = hasMeasureAnchor ? 'Replace Anchor' : 'Set from Selection';
  createMeasureSegmentBtn.disabled = !hasMeasureAnchor;
  createMeasureSegmentBtn.textContent = isEditing ? 'Update Segment' : 'Create Measure Segment';
  clearMeasureDraftBtn.disabled = !hasMeasureAnchor;
  clearMeasureDraftBtn.textContent = isEditing ? 'Cancel Edit' : 'Clear Draft';

  autoCalculateLengthToggle.checked = autoCalculateLength;

  for (const button of measureLengthPresetGroup.querySelectorAll('[data-measure-length]')) {
    const isCustom = button.dataset.measureLength === 'custom';
    const isActive = isCustom ? usesCustomLength : Number(button.dataset.measureLength) === state.measureDraft.segmentLengthMeasures;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  }
}

function renderMeasureSummary() {
  measureCountText.textContent = String(state.measureGrid.measures.length);
  measureSegmentCountText.textContent = String(state.measureGrid.segments.length);

  const active = state.measureGrid.segments.find((segment) => segment.id === state.measureGrid.activeSegmentId);
  activeMeasureSegmentText.textContent = active
    ? `M${active.startMeasureIndex}-M${active.startMeasureIndex + active.segmentLengthMeasures - 1}`
    : '—';

  clearMeasureGridBtn.disabled = state.measureGrid.segments.length === 0;
}

function renderMeasureOptions() {
  snapToMeasuresToggle.checked = state.measureGrid.snapToMeasures;
  showMeasureNumbersToggle.checked = state.measureGrid.showMeasureNumbers;
  showSegmentBoundariesToggle.checked = state.measureGrid.showSegmentBoundaries;
}

function renderMeasureSegmentList() {
  clearNode(measureSegmentList);
  const hasSegments = state.measureGrid.segments.length > 0;
  measureSegmentEmptyState.style.display = hasSegments ? 'none' : 'block';

  for (const [segmentIndex, segment] of state.measureGrid.segments.entries()) {
    const segmentMeasures = state.measureGrid.measures.filter((measure) => measure.segmentId === segment.id);
    const lastMeasureIndex = segmentMeasures.at(-1)?.index ?? segment.startMeasureIndex;

    const liveDuration = segment.measureDuration;

    const item = document.createElement('div');
    item.className = 'measure-segment-item';
    item.dataset.id = String(segment.id);
    if (segment.id === state.measureGrid.activeSegmentId || (state.metadataEditor.type === 'measure' && state.metadataEditor.id === segment.id)) {
      item.classList.add('active');
    }

    const detailLine = getMetadataSummary(segment.metadata) || `Anchor ${formatRange(segment.measureAnchor)}`;
    const secondaryLine = getMetadataSummary(segment.metadata)
      ? `Anchor ${formatRange(segment.measureAnchor)}`
      : '';

    item.innerHTML = `
      <div>
        <div class="segment-title">${escapeHtml(segment.name)} · M${segment.startMeasureIndex}-M${lastMeasureIndex}</div>
        <div class="segment-meta">${escapeHtml(detailLine)}${secondaryLine ? `<div class="segment-submeta">${escapeHtml(secondaryLine)}</div>` : ''}</div>
      </div>
      <div>
        <span class="segment-badge">${segment.segmentLengthMeasures} measures · ${liveDuration.toFixed(2)}s each</span>
      </div>
      <div class="segment-actions">
        <button class="mini-btn" data-measure-action="jump" data-id="${segment.id}">Jump</button>
        <button class="mini-btn" data-measure-action="edit" data-id="${segment.id}">Edit</button>
        <button class="mini-btn" data-measure-action="delete" data-id="${segment.id}">Delete</button>
      </div>
    `;

    measureSegmentList.appendChild(item);
  }

  renderMetadataEditor();
}

export function renderAllMeasureUI() {
  renderDraftAnchors();
  renderMeasureDraftPanel();
  renderMeasureSummary();
  renderMeasureOptions();
  renderMeasureSegmentList();
  renderMeasureOverlay();
  renderSegmentOverlay();
  renderMeasureRuler();
  renderSegmentDraftOverlay();
}
