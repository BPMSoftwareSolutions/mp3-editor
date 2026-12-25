// Entry point — wires all event listeners and runs init.
import { state, MIN_SEGMENT_SECONDS } from './state.js';
import {
  fileInput, projectFileInput, saveProjectBtn, loadProjectBtn, playBtn, pauseBtn, restartBtn,
  setInNowBtn, setOutNowBtn, previewSelectionBtn, addSegmentBtn,
  previewArrangementBtn, exportArrangementMp3Btn, exportSegmentsBtn,
  setMeasureAnchorBtn, createMeasureSegmentBtn,
  clearMeasureDraftBtn, clearMeasureGridBtn,
  segmentLengthMeasuresInput, measureLengthPresetGroup,
  autoCalculateLengthToggle,
  snapToMeasuresToggle, showMeasureNumbersToggle, showSegmentBoundariesToggle,
  zoomSelect, fitBtn, seekRange, timelineShell,
  waveformZone, waveformCanvas, sourceRuler, sourceRulerPlayhead,
  waveformNavigator, waveformNavigatorViewport,
  waveformNavigatorHandleStart, waveformNavigatorHandleEnd,
  selection, inHandle, outHandle,
  segmentList, measureSegmentList, clipLane,
  segmentsTabBtn, clipsTabBtn, arrangementTabBtn,
  segmentsTabPanel, clipsTabPanel, arrangementTabPanel,
  metadataNameInput, metadataClientInput, metadataStoryInput, metadataNotesInput,
  zoomStat, statusStat,
} from './elements.js';
import {
  setSelection, beginDrag, handleDrag, endDrag,
  pointerXWithinWaveform, pixelsToTime, updateTransportUI,
} from './timeline.js';
import { setWaveformWidth, fitWaveformToTrack, drawWaveform } from './waveform.js';
import {
  loadFile, playSource, pauseSource, restartSource,
  syncSelectionToPlayhead, previewSelection,
  stopArrangementPreview, previewArrangement, exportArrangementAsMp3,
} from './audio.js';
import {
  addCurrentSelectionAsSegment, renderSegments, renderArrangement,
  loadSegmentToSelection, exportCutPlan,
} from './segments.js';
import {
  setMeasureAnchorFromSelection, setSegmentLengthMeasures,
  createMeasureSegmentFromDraft, clearMeasureDraft, clearMeasureGrid,
  setSnapToMeasures, setShowMeasureNumbers, setShowSegmentBoundaries,
  setAutoCalculateLength,
  jumpToMeasureSegment, editMeasureSegment, deleteMeasureSegment, renderAllMeasureUI,
} from './measures.js';
import { saveProjectToFile, parseProjectFile, applyProjectSnapshot } from './project.js';
import { renderMetadataEditor, setMetadataTarget, updateActiveMetadataField } from './metadata.js';

// ── File load ──────────────────────────────────────────────────────────────────

function activateBottomTab(tabName) {
  const tabs = {
    segments: { button: segmentsTabBtn, panel: segmentsTabPanel },
    clips: { button: clipsTabBtn, panel: clipsTabPanel },
    arrangement: { button: arrangementTabBtn, panel: arrangementTabPanel },
  };

  for (const [name, { button, panel }] of Object.entries(tabs)) {
    const isActive = name === tabName;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-selected', isActive ? 'true' : 'false');
    panel.classList.toggle('active', isActive);
    panel.hidden = !isActive;
  }
}

function formatZoomValue(value) {
  return Math.abs(value - Math.round(value)) < 0.01 ? `${Math.round(value)}x` : `${value.toFixed(2)}x`;
}

function syncZoomStat() {
  zoomStat.textContent = formatZoomValue(state.zoom);
}

function getNavigatorFractions() {
  const shellWidth = Math.max(timelineShell?.clientWidth || 0, 1);
  const totalWidth = Math.max(state.waveformWidth || shellWidth, shellWidth);
  const viewportWidth = Math.min(shellWidth / totalWidth, 1);
  const left = totalWidth ? Math.min((timelineShell?.scrollLeft || 0) / totalWidth, 1 - viewportWidth) : 0;
  return {
    left,
    right: Math.min(left + viewportWidth, 1),
    width: viewportWidth,
  };
}

function getNavigatorMinViewportFraction() {
  if (!state.audioBuffer || !timelineShell || !waveformNavigator) return 1;
  const shellWidth = Math.max(timelineShell.clientWidth, 1);
  const maxWaveformWidth = Math.max(shellWidth, Math.round(state.audioBuffer.duration * 24 * 8));
  const zoomLimitFraction = shellWidth / maxWaveformWidth;
  const pixelLimitFraction = 28 / Math.max(waveformNavigator.clientWidth, 1);
  return Math.min(1, Math.max(zoomLimitFraction, pixelLimitFraction));
}

function syncWaveformNavigator() {
  const hasAudio = Boolean(state.audioBuffer && timelineShell);
  waveformNavigatorViewport.hidden = !hasAudio;
  if (!hasAudio) return;

  const { left, width } = getNavigatorFractions();
  waveformNavigatorViewport.style.left = `${left * 100}%`;
  waveformNavigatorViewport.style.width = `${width * 100}%`;
}

function getPlayheadCenteredScrollLeft() {
  if (!state.audioBuffer || !timelineShell) return null;
  const duration = state.audioBuffer.duration || 0;
  if (!duration) return null;

  const playheadTime = Math.min(Math.max(state.audioElement?.currentTime || 0, 0), duration);
  const playheadPx = (playheadTime / duration) * state.waveformWidth;
  const maxScroll = Math.max(state.waveformWidth - timelineShell.clientWidth, 0);
  const centeredScrollLeft = playheadPx - (timelineShell.clientWidth / 2);

  return maxScroll ? Math.min(Math.max(centeredScrollLeft, 0), maxScroll) : 0;
}

function applyNavigatorViewport(leftFraction, rightFraction, options = {}) {
  if (!state.audioBuffer || !timelineShell) return;

  const { centerOnPlayhead = false } = options;

  const shellWidth = Math.max(timelineShell.clientWidth, 1);
  const minViewportFraction = getNavigatorMinViewportFraction();
  let nextLeft = Math.max(0, leftFraction);
  let nextRight = Math.min(1, rightFraction);

  if (nextRight - nextLeft < minViewportFraction) {
    nextRight = nextLeft + minViewportFraction;
  }
  if (nextRight > 1) {
    const overflow = nextRight - 1;
    nextLeft = Math.max(0, nextLeft - overflow);
    nextRight = 1;
  }
  if (nextRight - nextLeft < minViewportFraction) {
    nextLeft = Math.max(0, nextRight - minViewportFraction);
  }

  const viewportFraction = Math.max(nextRight - nextLeft, minViewportFraction);
  const nextWidth = shellWidth / viewportFraction;
  const actualWidth = Math.max(shellWidth, Math.round(nextWidth));

  state.zoom = Math.max(0.25, Math.min(8, actualWidth / (state.audioBuffer.duration * 24)));
  syncZoomStat();
  setWaveformWidth(actualWidth);

  if (centerOnPlayhead) {
    timelineShell.scrollLeft = getPlayheadCenteredScrollLeft() ?? 0;
  } else {
    const maxScroll = Math.max(state.waveformWidth - shellWidth, 0);
    timelineShell.scrollLeft = maxScroll ? Math.min(Math.max(nextLeft * state.waveformWidth, 0), maxScroll) : 0;
  }

  syncWaveformNavigator();
}

let navigatorDrag = null;

function startNavigatorDrag(mode, event) {
  if (!state.audioBuffer || !waveformNavigator) return;
  event.preventDefault();

  const fractions = getNavigatorFractions();
  navigatorDrag = {
    mode,
    startX: event.clientX,
    left: fractions.left,
    right: fractions.right,
  };
  waveformNavigatorViewport.classList.add('dragging');
}

function updateNavigatorDrag(clientX) {
  if (!navigatorDrag || !waveformNavigator || !timelineShell) return;
  const deltaFraction = (clientX - navigatorDrag.startX) / Math.max(waveformNavigator.clientWidth, 1);

  if (navigatorDrag.mode === 'move') {
    const width = navigatorDrag.right - navigatorDrag.left;
    const nextLeft = Math.max(0, Math.min(navigatorDrag.left + deltaFraction, 1 - width));
    const maxScroll = Math.max(state.waveformWidth - timelineShell.clientWidth, 0);
    timelineShell.scrollLeft = maxScroll ? Math.min(Math.max(nextLeft * state.waveformWidth, 0), maxScroll) : 0;
    syncWaveformNavigator();
    return;
  }

  if (navigatorDrag.mode === 'resize-start') {
    applyNavigatorViewport(navigatorDrag.left + deltaFraction, navigatorDrag.right, { centerOnPlayhead: true });
    return;
  }

  if (navigatorDrag.mode === 'resize-end') {
    applyNavigatorViewport(navigatorDrag.left, navigatorDrag.right + deltaFraction, { centerOnPlayhead: true });
  }
}

function stopNavigatorDrag() {
  if (!navigatorDrag) return;
  navigatorDrag = null;
  waveformNavigatorViewport.classList.remove('dragging');
}

fileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    await loadFile(file);
  } catch (err) {
    console.error(err);
    statusStat.textContent = 'Load Failed';
  }
});

saveProjectBtn.addEventListener('click', () => {
  saveProjectToFile();
});

loadProjectBtn.addEventListener('click', () => {
  projectFileInput.click();
});

projectFileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  try {
    const snapshot = await parseProjectFile(file);
    applyProjectSnapshot(snapshot);
  } catch (err) {
    console.error(err);
    statusStat.textContent = 'Project Load Failed';
  } finally {
    projectFileInput.value = '';
  }
});

// ── Transport ──────────────────────────────────────────────────────────────────

playBtn.addEventListener('click', playSource);
pauseBtn.addEventListener('click', pauseSource);
restartBtn.addEventListener('click', restartSource);

setInNowBtn.addEventListener('click', () => syncSelectionToPlayhead('in'));
setOutNowBtn.addEventListener('click', () => syncSelectionToPlayhead('out'));
previewSelectionBtn.addEventListener('click', previewSelection);
addSegmentBtn.addEventListener('click', () => {
  if (addCurrentSelectionAsSegment()) {
    activateBottomTab('clips');
  }
});
previewArrangementBtn.addEventListener('click', () => {
  activateBottomTab('arrangement');
  previewArrangement();
});
exportArrangementMp3Btn.addEventListener('click', exportArrangementAsMp3);
exportSegmentsBtn.addEventListener('click', exportCutPlan);

setMeasureAnchorBtn.addEventListener('click', () => {
  statusStat.textContent = setMeasureAnchorFromSelection() ? 'Measure Anchor Set' : 'Selection Needed';
});

segmentLengthMeasuresInput.addEventListener('input', () => {
  const nextValue = setSegmentLengthMeasures(segmentLengthMeasuresInput.value);
  statusStat.textContent = `Segment Length ${nextValue} Measures`;
});

measureLengthPresetGroup.addEventListener('click', (e) => {
  const button = e.target.closest('button[data-measure-length]');
  if (!button) return;

  const { measureLength } = button.dataset;
  if (measureLength === 'custom') {
    const nextValue = setSegmentLengthMeasures(segmentLengthMeasuresInput.value);
    segmentLengthMeasuresInput.focus();
    segmentLengthMeasuresInput.select();
    statusStat.textContent = `Segment Length ${nextValue} Measures`;
    return;
  }

  const nextValue = setSegmentLengthMeasures(measureLength);
  statusStat.textContent = `Segment Length ${nextValue} Measures`;
});

createMeasureSegmentBtn.addEventListener('click', () => {
  const created = createMeasureSegmentFromDraft();
  statusStat.textContent = created ? 'Measure Segment Created' : 'Anchor Draft Incomplete';
  if (created) {
    activateBottomTab('segments');
  }
});

clearMeasureDraftBtn.addEventListener('click', () => {
  clearMeasureDraft();
  statusStat.textContent = 'Measure Draft Cleared';
});

clearMeasureGridBtn.addEventListener('click', () => {
  clearMeasureGrid();
  statusStat.textContent = 'Measure Grid Cleared';
});

autoCalculateLengthToggle.addEventListener('change', () => {
  setAutoCalculateLength(autoCalculateLengthToggle.checked);
  statusStat.textContent = autoCalculateLengthToggle.checked ? 'Auto-calculate On' : 'Auto-calculate Off';
});

snapToMeasuresToggle.addEventListener('change', () => {
  setSnapToMeasures(snapToMeasuresToggle.checked);
  statusStat.textContent = snapToMeasuresToggle.checked ? 'Measure Snap On' : 'Measure Snap Off';
});

showMeasureNumbersToggle.addEventListener('change', () => {
  setShowMeasureNumbers(showMeasureNumbersToggle.checked);
});

showSegmentBoundariesToggle.addEventListener('change', () => {
  setShowSegmentBoundaries(showSegmentBoundariesToggle.checked);
});

// ── Zoom / Fit ─────────────────────────────────────────────────────────────────

zoomSelect.addEventListener('change', () => {
  state.zoom = Number(zoomSelect.value);
  syncZoomStat();
  fitWaveformToTrack();
});

fitBtn.addEventListener('click', () => {
  state.zoom = 1;
  zoomSelect.value = '1';
  syncZoomStat();
  fitWaveformToTrack();
});

// ── Seek ───────────────────────────────────────────────────────────────────────

function seekSourceToRulerClientX(clientX) {
  if (!state.audioElement || !state.audioBuffer?.duration) return;
  const rect = sourceRuler.getBoundingClientRect();
  const x = clientX - rect.left;
  state.audioElement.currentTime = pixelsToTime(x);
  updateTransportUI();
}

seekRange.addEventListener('input', () => {
  if (!state.audioElement || !state.audioBuffer?.duration) return;
  state.audioElement.currentTime = state.audioBuffer.duration * (Number(seekRange.value) / 100);
  updateTransportUI();
});

let isDraggingSourceRulerPlayhead = false;

sourceRulerPlayhead.addEventListener('pointerdown', (e) => {
  if (!state.audioBuffer || !state.audioElement) return;
  e.preventDefault();
  e.stopPropagation();
  isDraggingSourceRulerPlayhead = true;
  sourceRulerPlayhead.setPointerCapture(e.pointerId);
  seekSourceToRulerClientX(e.clientX);
});

sourceRulerPlayhead.addEventListener('pointermove', (e) => {
  if (!isDraggingSourceRulerPlayhead) return;
  seekSourceToRulerClientX(e.clientX);
});

function stopDraggingSourceRulerPlayhead(pointerId) {
  if (!isDraggingSourceRulerPlayhead) return;
  isDraggingSourceRulerPlayhead = false;
  if (pointerId != null && sourceRulerPlayhead.hasPointerCapture(pointerId)) {
    sourceRulerPlayhead.releasePointerCapture(pointerId);
  }
}

sourceRulerPlayhead.addEventListener('pointerup', (e) => {
  stopDraggingSourceRulerPlayhead(e.pointerId);
});

sourceRulerPlayhead.addEventListener('lostpointercapture', () => {
  isDraggingSourceRulerPlayhead = false;
});

// ── Waveform pointer events ────────────────────────────────────────────────────

waveformZone.addEventListener('pointerdown', (e) => {
  if (!state.audioBuffer) return;
  if (e.target === inHandle || e.target === outHandle) return;
  if (e.target === selection) {
    // Lock selection body move when a span is defined (left edge is anchored)
    if (state.measureDraft.measureAnchor && state.measureDraft.segmentSpanEnd !== null) return;
    beginDrag('move', e.clientX);
    selection.setPointerCapture(e.pointerId);
    return;
  }
  const x = pointerXWithinWaveform(e.clientX);
  state.createAnchor = x;
  state.dragMode     = 'create';
  setSelection(pixelsToTime(x), pixelsToTime(x) + MIN_SEGMENT_SECONDS);
  waveformZone.setPointerCapture(e.pointerId);
});

inHandle.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  // Lock left edge when span is defined
  if (state.measureDraft.measureAnchor && state.measureDraft.segmentSpanEnd !== null) return;
  beginDrag('in', e.clientX);
  inHandle.setPointerCapture(e.pointerId);
});

outHandle.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  if (state.measureDraft.measureAnchor && state.audioBuffer) {
    // Enter segment-span mode: right handle defines the phrase length
    state.measureDraft.isDraggingSegmentSpan = true;
    beginDrag('segment-span', e.clientX);
  } else {
    beginDrag('out', e.clientX);
  }
  outHandle.setPointerCapture(e.pointerId);
});

window.addEventListener('pointermove', (e) => handleDrag(e.clientX));
window.addEventListener('pointerup',   endDrag);

// Click ruler to seek
sourceRuler.addEventListener('click', (e) => {
  seekSourceToRulerClientX(e.clientX);
});

// Double-click canvas to seek
waveformCanvas.addEventListener('dblclick', (e) => {
  if (!state.audioBuffer || !state.audioElement) return;
  state.audioElement.currentTime = pixelsToTime(pointerXWithinWaveform(e.clientX));
  updateTransportUI();
});

// ── Segment list click delegation ──────────────────────────────────────────────

segmentList.addEventListener('click', (e) => {
  const item = e.target.closest('.segment-item');
  if (item?.dataset.id) {
    setMetadataTarget('clip', Number(item.dataset.id));
  }

  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const id    = Number(btn.dataset.id);
  const index = state.segments.findIndex(s => s.id === id);
  if (index === -1) return;
  const segment = state.segments[index];
  const action  = btn.dataset.action;

  if (action === 'load') {
    loadSegmentToSelection(segment);
    return;
  }
  if (action === 'preview') {
    loadSegmentToSelection(segment);
    previewSelection();
    return;
  }
  if (action === 'up' && index > 0) {
    [state.segments[index - 1], state.segments[index]] = [state.segments[index], state.segments[index - 1]];
  } else if (action === 'down' && index < state.segments.length - 1) {
    [state.segments[index + 1], state.segments[index]] = [state.segments[index], state.segments[index + 1]];
  } else if (action === 'delete') {
    state.segments.splice(index, 1);
  }
  renderSegments();
  renderArrangement();
});

measureSegmentList.addEventListener('click', (e) => {
  const item = e.target.closest('.measure-segment-item');
  if (item?.dataset.id) {
    setMetadataTarget('measure', item.dataset.id);
  }

  const btn = e.target.closest('button[data-measure-action]');
  if (!btn) return;

  const { id, measureAction } = btn.dataset;
  if (!id) return;

  if (measureAction === 'jump') {
    if (jumpToMeasureSegment(id)) {
      activateBottomTab('segments');
      setSelection(state.selectionStart, state.selectionEnd);
      updateTransportUI();
      statusStat.textContent = 'Measure Segment Loaded';
    }
    return;
  }

  if (measureAction === 'edit') {
    if (editMeasureSegment(id)) {
      setSelection(state.selectionStart, state.selectionEnd);
      updateTransportUI();
      statusStat.textContent = 'Editing — drag right handle to redefine span';
    }
    return;
  }

  if (measureAction === 'delete') {
    statusStat.textContent = deleteMeasureSegment(id) ? 'Measure Segment Deleted' : 'Segment Not Found';
  }
});

clipLane.addEventListener('click', (e) => {
  const block = e.target.closest('.clip-block');
  if (!block?.dataset.id) return;
  const id = Number(block.dataset.id);
  const segment = state.segments.find((item) => item.id === id);
  if (!segment) return;
  loadSegmentToSelection(segment);
  activateBottomTab('clips');
});

function handleMetadataInput(field, value) {
  if (!updateActiveMetadataField(field, value)) return;
  renderSegments();
  renderArrangement();
  renderAllMeasureUI();
}

metadataNameInput.addEventListener('input', (e) => {
  handleMetadataInput('name', e.target.value);
});

metadataClientInput.addEventListener('input', (e) => {
  handleMetadataInput('client', e.target.value);
});

metadataStoryInput.addEventListener('input', (e) => {
  handleMetadataInput('story', e.target.value);
});

metadataNotesInput.addEventListener('input', (e) => {
  handleMetadataInput('notes', e.target.value);
});

// ── Mouse-wheel zoom centered on cursor ───────────────────────────────────────

timelineShell.addEventListener('wheel', (e) => {
  if (!state.audioBuffer) return;
  e.preventDefault();

  const shell       = e.currentTarget;
  const shellRect   = shell.getBoundingClientRect();

  // Absolute pixel within the waveform at the cursor position
  const cursorScreenX      = e.clientX - shellRect.left;
  const cursorAbsolutePx   = cursorScreenX + shell.scrollLeft;
  const cursorTimeFraction = cursorAbsolutePx / state.waveformWidth;

  // Apply zoom step (15% per notch)
  const factor   = e.deltaY < 0 ? 1.15 : 1 / 1.15;
  state.zoom     = Math.max(0.25, Math.min(8, state.zoom * factor));
  syncZoomStat();

  // Recompute and apply new width
  const shellWidth = Math.max(Math.floor(shell.clientWidth), 1000);
  const newWidth   = Math.max(shellWidth, Math.round(state.audioBuffer.duration * 24 * state.zoom));
  setWaveformWidth(newWidth);

  // Scroll so the time under the cursor stays under the cursor
  shell.scrollLeft = cursorTimeFraction * state.waveformWidth - cursorScreenX;
}, { passive: false });

timelineShell.addEventListener('scroll', syncWaveformNavigator, { passive: true });

waveformNavigatorViewport.addEventListener('pointerdown', (e) => {
  if (e.target === waveformNavigatorHandleStart || e.target === waveformNavigatorHandleEnd) return;
  startNavigatorDrag('move', e);
});

waveformNavigatorHandleStart.addEventListener('pointerdown', (e) => {
  startNavigatorDrag('resize-start', e);
});

waveformNavigatorHandleEnd.addEventListener('pointerdown', (e) => {
  startNavigatorDrag('resize-end', e);
});

waveformNavigator.addEventListener('click', (e) => {
  if (!state.audioBuffer || e.target.closest('.waveform-navigator-viewport')) return;
  const rect = waveformNavigator.getBoundingClientRect();
  const clickFraction = (e.clientX - rect.left) / Math.max(rect.width, 1);
  const { width } = getNavigatorFractions();
  const nextLeft = Math.max(0, Math.min(clickFraction - (width / 2), 1 - width));
  const maxScroll = Math.max(state.waveformWidth - timelineShell.clientWidth, 0);
  timelineShell.scrollLeft = maxScroll ? Math.min(Math.max(nextLeft * state.waveformWidth, 0), maxScroll) : 0;
  syncWaveformNavigator();
});

window.addEventListener('pointermove', (e) => {
  updateNavigatorDrag(e.clientX);
});

window.addEventListener('pointerup', stopNavigatorDrag);
document.addEventListener('waveformviewportchange', syncWaveformNavigator);

// ── Resize ─────────────────────────────────────────────────────────────────────

window.addEventListener('resize', () => {
  if (state.audioBuffer) {
    fitWaveformToTrack();
  } else {
    const w     = Math.max(Math.floor(timelineShell?.clientWidth || 0), 1000);
    waveformCanvas.style.width = `${w}px`;
  }
  renderArrangement();
  updateTransportUI();
  renderAllMeasureUI();
  syncWaveformNavigator();
});

// ── Waveform height resize ─────────────────────────────────────────────────────

document.getElementById('waveformResizeHandle').addEventListener('mousedown', (e) => {
  e.preventDefault();
  const startY      = e.clientY;
  const startHeight = waveformCanvas.height;

  function move(ev) {
    const newHeight = Math.max(80, Math.min(600, startHeight + (ev.clientY - startY)));
    waveformCanvas.height = newHeight;
    drawWaveform();
  }

  function up() {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
  }

  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
});

// ── Spacebar play / pause ──────────────────────────────────────────────────────

function isEditableTarget(target) {
  return Boolean(target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));
}

document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space') return;
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  if (isEditableTarget(e.target)) return;
  e.preventDefault();
  if (!state.audioElement) return;
  state.audioElement.paused ? playSource() : pauseSource();
});

segmentsTabBtn.addEventListener('click', () => activateBottomTab('segments'));
clipsTabBtn.addEventListener('click', () => activateBottomTab('clips'));
arrangementTabBtn.addEventListener('click', () => activateBottomTab('arrangement'));

// ── Init ───────────────────────────────────────────────────────────────────────

drawWaveform();
renderSegments();
renderArrangement();
renderAllMeasureUI();
renderMetadataEditor();
activateBottomTab('segments');
syncZoomStat();
syncWaveformNavigator();
