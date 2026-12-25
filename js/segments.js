// Clip CRUD, segment list rendering, arrangement timeline, and clipboard export.
import { state, MIN_SEGMENT_SECONDS } from './state.js';
import { formatDetailedTime, escapeHtml } from './helpers.js';
import {
  segmentList, segmentEmptyState, exportSegmentsBtn, previewArrangementBtn, exportArrangementMp3Btn,
  clipLane, arrangementRuler, arrangementHint,
  clipCountStat, arrangementStat, statusStat,
} from './elements.js';
import { setSelection, updateTransportUI } from './timeline.js';
import { buildRuler } from './waveform.js';
import {
  createDefaultMetadata, getDefaultClipName, getMetadataSummary,
  renderMetadataEditor, setMetadataTarget,
} from './metadata.js';

// ── Add clip from current selection ──────────────────────────────────────────

export function addCurrentSelectionAsSegment() {
  const duration = Math.max(state.selectionEnd - state.selectionStart, 0);
  if (duration < MIN_SEGMENT_SECONDS) {
    statusStat.textContent = 'Clip Too Short';
    return false;
  }
  state.segments.push({
    id:       state.segmentIdCounter++,
    name:     getDefaultClipName(state.segments.length),
    start:    state.selectionStart,
    end:      state.selectionEnd,
    duration,
    metadata: createDefaultMetadata(),
  });
  state.activeSegmentId = state.segments[state.segments.length - 1].id;
  setMetadataTarget('clip', state.activeSegmentId);
  renderSegments();
  renderArrangement();
  statusStat.textContent = 'Clip Added';
  return true;
}

// ── Segment list rendering ────────────────────────────────────────────────────

export function renderSegments() {
  segmentList.innerHTML = '';
  const has = state.segments.length > 0;
  segmentEmptyState.style.display   = has ? 'none'  : 'block';
  exportSegmentsBtn.disabled         = !has;
  previewArrangementBtn.disabled     = !has;
  exportArrangementMp3Btn.disabled   = !has;
  clipCountStat.textContent          = String(state.segments.length);
  const total = state.segments.reduce((s, seg) => s + seg.duration, 0);
  arrangementStat.textContent = `${total.toFixed(2)}s`;

  state.segments.forEach((segment, index) => {
    const detailLine = getMetadataSummary(segment.metadata)
      || `Source: ${formatDetailedTime(segment.start)} → ${formatDetailedTime(segment.end)} · ${segment.duration.toFixed(2)}s`;
    const secondaryLine = getMetadataSummary(segment.metadata)
      ? `Source: ${formatDetailedTime(segment.start)} → ${formatDetailedTime(segment.end)} · ${segment.duration.toFixed(2)}s`
      : '';
    const item = document.createElement('div');
    item.className = 'segment-item';
    item.dataset.id = String(segment.id);
    if (segment.id === state.activeSegmentId || (state.metadataEditor.type === 'clip' && state.metadataEditor.id === segment.id)) {
      item.classList.add('active');
    }
    item.innerHTML = `
      <div>
        <div class="segment-title">${escapeHtml(segment.name)}</div>
        <div class="segment-meta">
          ${escapeHtml(detailLine)}
          ${secondaryLine ? `<div class="segment-submeta">${escapeHtml(secondaryLine)}</div>` : ''}
        </div>
      </div>
      <div>
        <span class="segment-badge">Performance slot ${index + 1}</span>
      </div>
      <div class="segment-actions">
        <button class="mini-btn" data-action="load"    data-id="${segment.id}">Load</button>
        <button class="mini-btn" data-action="preview" data-id="${segment.id}">Preview</button>
        <button class="mini-btn" data-action="up"      data-id="${segment.id}" ${index === 0 ? 'disabled' : ''}>Up</button>
        <button class="mini-btn" data-action="down"    data-id="${segment.id}" ${index === state.segments.length - 1 ? 'disabled' : ''}>Down</button>
        <button class="mini-btn" data-action="delete"  data-id="${segment.id}">Delete</button>
      </div>
    `;
    segmentList.appendChild(item);
  });

  renderMetadataEditor();
}

// ── Arrangement timeline rendering ────────────────────────────────────────────

export function renderArrangement() {
  clipLane.innerHTML = '';
  const total     = state.segments.reduce((s, seg) => s + seg.duration, 0);
  const laneWidth = clipLane.clientWidth || 1000;
  buildRuler(arrangementRuler, Math.max(total, 1), laneWidth, true);

  if (!state.segments.length) {
    arrangementHint.textContent = 'Saved clips appear here in performance order.';
    return;
  }

  arrangementHint.textContent = 'Preview Arrangement plays these clips back-to-back.';
  let cursor = 0;

  state.segments.forEach((segment) => {
    const left  = total ? (cursor / total) * laneWidth : 0;
    const width = total ? Math.max((segment.duration / total) * laneWidth, 76) : laneWidth;
    const subtitle = segment.metadata?.story || segment.metadata?.client || `${formatDetailedTime(segment.start)} → ${formatDetailedTime(segment.end)}`;
    const clip  = document.createElement('div');
    clip.className    = 'clip-block';
    clip.dataset.id   = String(segment.id);
    clip.style.left   = `${left}px`;
    clip.style.width  = `${Math.min(width, laneWidth - left)}px`;
    clip.title = [segment.name, getMetadataSummary(segment.metadata), `${formatDetailedTime(segment.start)} → ${formatDetailedTime(segment.end)}`]
      .filter(Boolean)
      .join('\n');
    clip.innerHTML    = `
      <div class="clip-name">${escapeHtml(segment.name)}</div>
      <div class="clip-sub">${escapeHtml(subtitle)}</div>
    `;
    clipLane.appendChild(clip);
    cursor += segment.duration;
  });

  buildRuler(arrangementRuler, Math.max(total, 1), laneWidth, true);
}

// ── Load segment into selection ───────────────────────────────────────────────

export function loadSegmentToSelection(segment) {
  state.activeSegmentId = segment.id;
  setMetadataTarget('clip', segment.id);
  setSelection(segment.start, segment.end);
  if (state.audioElement) {
    state.audioElement.currentTime = segment.start;
    updateTransportUI();
  }
  renderArrangement();
}

// ── Clipboard export ──────────────────────────────────────────────────────────

export function exportCutPlan() {
  if (!state.segments.length) return;
  const total = state.segments.reduce((s, seg) => s + seg.duration, 0);
  const lines = [
    `Track: ${state.fileName}`,
    'Performance cut plan:',
    ...state.segments.flatMap((seg, i) => {
      const block = [
        `${i + 1}. ${seg.name}`,
        `   Source: ${formatDetailedTime(seg.start)} to ${formatDetailedTime(seg.end)} (${seg.duration.toFixed(2)}s)`,
      ];
      if (seg.metadata?.client) block.push(`   Client: ${seg.metadata.client}`);
      if (seg.metadata?.story) block.push(`   Story: ${seg.metadata.story}`);
      if (seg.metadata?.notes) block.push(`   Notes: ${seg.metadata.notes}`);
      return block;
    }),
    `Total arranged duration: ${total.toFixed(2)}s`,
  ];
  navigator.clipboard.writeText(lines.join('\n'))
    .then(()  => { statusStat.textContent = 'Cut Plan Copied'; })
    .catch(()  => { statusStat.textContent = 'Copy Failed'; });
}
