import { state } from './state.js';
import { clamp } from './helpers.js';
import { statusStat } from './elements.js';
import { setSelection, updateTransportUI, getDuration } from './timeline.js';
import { fitWaveformToTrack } from './waveform.js';
import { renderSegments, renderArrangement } from './segments.js';
import { regenerateMeasureGrid, renderAllMeasureUI } from './measures.js';
import {
  sanitizeClipSegment, sanitizeMeasureSegment, renderMetadataEditor,
} from './metadata.js';

const PROJECT_VERSION = 1;

function getProjectFileName() {
  const baseName = state.fileName ? state.fileName.replace(/\.[^.]+$/, '') : 'mp3-editor-project';
  return `${baseName}.mp3-editor.json`;
}

function safeClipSegments(segments) {
  return segments.map((segment, index) => sanitizeClipSegment(segment, index));
}

function safeMeasureSegments(segments) {
  return segments.map((segment, index) => sanitizeMeasureSegment(segment, index));
}

function downloadTextFile(fileName, text, mimeType) {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

function getSnapshotSelection() {
  return {
    start: state.selectionStart,
    end: state.selectionEnd,
  };
}

function getSnapshotCurrentTime() {
  return state.audioElement?.currentTime ?? 0;
}

export function buildProjectSnapshot() {
  return {
    version: PROJECT_VERSION,
    savedAt: new Date().toISOString(),
    audio: {
      fileName: state.fileName || null,
      duration: state.audioBuffer?.duration ?? null,
    },
    view: {
      zoom: state.zoom,
      selection: getSnapshotSelection(),
      currentTime: getSnapshotCurrentTime(),
    },
    clips: {
      segments: safeClipSegments(state.segments),
      segmentIdCounter: state.segmentIdCounter,
      activeSegmentId: state.activeSegmentId,
    },
    measure: {
      draft: {
        measureAnchor: state.measureDraft.measureAnchor ? { ...state.measureDraft.measureAnchor } : null,
        segmentLengthMeasures: state.measureDraft.segmentLengthMeasures,
      },
      grid: {
        segments: safeMeasureSegments(state.measureGrid.segments),
        activeSegmentId: state.measureGrid.activeSegmentId,
        snapToMeasures: state.measureGrid.snapToMeasures,
        showMeasureNumbers: state.measureGrid.showMeasureNumbers,
        showSegmentBoundaries: state.measureGrid.showSegmentBoundaries,
        segmentIdCounter: state.measureGrid.segmentIdCounter,
      },
    },
  };
}

export function saveProjectToFile() {
  const snapshot = buildProjectSnapshot();
  downloadTextFile(getProjectFileName(), JSON.stringify(snapshot, null, 2), 'application/json');
  statusStat.textContent = 'Project Saved';
}

export async function parseProjectFile(file) {
  const text = await file.text();
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid project file');
  }
  if (parsed.version !== PROJECT_VERSION) {
    throw new Error(`Unsupported project version: ${parsed.version}`);
  }
  return parsed;
}

function canApplyProjectNow(snapshot) {
  if (!state.audioBuffer) return false;
  const expectedFileName = snapshot.audio?.fileName;
  if (!expectedFileName || !state.fileName) return true;
  return expectedFileName === state.fileName;
}

function restoreClipState(snapshot) {
  const clipSegments = snapshot.clips?.segments ?? [];
  state.segments = safeClipSegments(clipSegments);
  state.segmentIdCounter = snapshot.clips?.segmentIdCounter
    ?? ((Math.max(0, ...state.segments.map((segment) => Number(segment.id) || 0))) + 1);
  state.activeSegmentId = snapshot.clips?.activeSegmentId ?? null;
}

function restoreMeasureState(snapshot) {
  state.measureDraft.measureAnchor = snapshot.measure?.draft?.measureAnchor ?? null;
  state.measureDraft.segmentLengthMeasures = snapshot.measure?.draft?.segmentLengthMeasures ?? 8;

  state.measureGrid.segments = safeMeasureSegments(snapshot.measure?.grid?.segments ?? []);
  state.measureGrid.lastCreatedSegmentLabel = '';
  state.measureGrid.activeSegmentId = snapshot.measure?.grid?.activeSegmentId ?? null;
  state.measureGrid.snapToMeasures = snapshot.measure?.grid?.snapToMeasures ?? false;
  state.measureGrid.showMeasureNumbers = snapshot.measure?.grid?.showMeasureNumbers ?? true;
  state.measureGrid.showSegmentBoundaries = snapshot.measure?.grid?.showSegmentBoundaries ?? true;
  state.measureGrid.segmentIdCounter = snapshot.measure?.grid?.segmentIdCounter ?? (state.measureGrid.segments.length + 1);
}

function restoreViewState(snapshot) {
  const duration = getDuration();
  state.zoom = snapshot.view?.zoom ?? 1;
  fitWaveformToTrack();

  const selectionStart = clamp(snapshot.view?.selection?.start ?? 0, 0, duration);
  const selectionEnd = clamp(snapshot.view?.selection?.end ?? selectionStart, 0, duration);
  setSelection(selectionStart, selectionEnd);

  if (state.audioElement) {
    state.audioElement.currentTime = clamp(snapshot.view?.currentTime ?? selectionStart, 0, duration);
  }
}

function renderRestoredState() {
  renderSegments();
  renderArrangement();
  regenerateMeasureGrid();
  updateTransportUI();
  renderAllMeasureUI();
  renderMetadataEditor();
}

export function applyProjectSnapshot(snapshot) {
  if (!canApplyProjectNow(snapshot)) {
    state.pendingProject = snapshot;
    const expectedFileName = snapshot.audio?.fileName;
    statusStat.textContent = expectedFileName
      ? `Project Loaded. Open ${expectedFileName} to restore it.`
      : 'Project Loaded. Open the matching audio file to restore it.';
    return { applied: false, pending: true };
  }

  state.pendingProject = null;
  restoreClipState(snapshot);
  restoreMeasureState(snapshot);
  restoreViewState(snapshot);
  renderRestoredState();
  statusStat.textContent = 'Project Restored';
  return { applied: true, pending: false };
}

export function applyPendingProjectIfReady() {
  if (!state.pendingProject) return false;
  const result = applyProjectSnapshot(state.pendingProject);
  return result.applied;
}