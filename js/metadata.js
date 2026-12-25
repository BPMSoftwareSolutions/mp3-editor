import { state } from './state.js';
import {
  metadataEmptyState, metadataEditorFields,
  metadataTargetType, metadataTargetSummary,
  metadataNameLabel, metadataClientLabel, metadataStoryLabel, metadataNotesLabel,
  metadataNameInput, metadataClientInput, metadataStoryInput, metadataNotesInput,
} from './elements.js';
import { formatDetailedTime } from './helpers.js';

function normalizeText(value) {
  return typeof value === 'string' ? value.replace(/\r\n/g, '\n') : '';
}

function hasMeaningfulText(value) {
  return normalizeText(value).trim().length > 0;
}

export function createDefaultMetadata(metadata = {}) {
  return {
    client: normalizeText(metadata.client),
    story: normalizeText(metadata.story),
    notes: normalizeText(metadata.notes),
  };
}

export function getDefaultClipName(index) {
  return `Clip ${index + 1}`;
}

export function getDefaultMeasureSegmentName(index) {
  return `Segment ${index + 1}`;
}

export function sanitizeClipSegment(segment, index = 0) {
  const name = normalizeText(segment.name);
  return {
    id: segment.id,
    name: hasMeaningfulText(name) ? name : getDefaultClipName(index),
    start: segment.start,
    end: segment.end,
    duration: segment.duration ?? Math.max(segment.end - segment.start, 0),
    metadata: createDefaultMetadata(segment.metadata),
  };
}

export function sanitizeMeasureSegment(segment, index = 0) {
  const name = normalizeText(segment.name);
  return {
    id: segment.id,
    name: hasMeaningfulText(name) ? name : getDefaultMeasureSegmentName(index),
    startMeasureIndex: segment.startMeasureIndex,
    measureAnchor: segment.measureAnchor ? { ...segment.measureAnchor } : null,
    measureDuration: segment.measureDuration,
    segmentLengthMeasures: segment.segmentLengthMeasures,
    regionStart: segment.regionStart,
    regionEnd: segment.regionEnd,
    metadata: createDefaultMetadata(segment.metadata),
  };
}

function getClipById(id) {
  return state.segments.find((segment) => segment.id === id) ?? null;
}

function getMeasureSegmentById(id) {
  return state.measureGrid.segments.find((segment) => segment.id === id) ?? null;
}

function getMeasureLastIndex(segment) {
  return segment.startMeasureIndex + segment.segmentLengthMeasures - 1;
}

export function getMetadataSummary(metadata) {
  const parts = [metadata?.story, metadata?.client].filter(hasMeaningfulText);
  return parts.join(' · ');
}

function getTargetDescriptor(type, item) {
  if (type === 'clip') {
    return {
      label: 'Clip',
      summary: `${formatDetailedTime(item.start)} → ${formatDetailedTime(item.end)} · ${item.duration.toFixed(2)}s`,
    };
  }

  return {
    label: 'Segment',
    summary: `M${item.startMeasureIndex}-M${getMeasureLastIndex(item)} · Anchor ${formatDetailedTime(item.measureAnchor?.start ?? 0)} → ${formatDetailedTime(item.measureAnchor?.end ?? 0)}`,
  };
}

export function getActiveMetadataTarget() {
  const { type, id } = state.metadataEditor;
  if (!type || id == null) return null;
  const item = type === 'clip' ? getClipById(id) : getMeasureSegmentById(id);
  if (!item) return null;
  return { type, item };
}

export function setMetadataTarget(type, id) {
  state.metadataEditor.type = type;
  state.metadataEditor.id = id;
  renderMetadataEditor();
}

export function clearMetadataTarget() {
  state.metadataEditor.type = null;
  state.metadataEditor.id = null;
  renderMetadataEditor();
}

export function updateActiveMetadataField(field, value) {
  const target = getActiveMetadataTarget();
  if (!target) return false;

  const normalizedValue = normalizeText(value);

  if (field === 'name') {
    target.item.name = normalizedValue;
    return true;
  }

  target.item.metadata = target.item.metadata || createDefaultMetadata();
  target.item.metadata[field] = normalizedValue;
  return true;
}

function setInputsDisabled(disabled) {
  metadataNameInput.disabled = disabled;
  metadataClientInput.disabled = disabled;
  metadataStoryInput.disabled = disabled;
  metadataNotesInput.disabled = disabled;
}

function renderMetadataLabels(type) {
  const isSegment = type === 'measure';
  metadataNameLabel.textContent = isSegment ? 'Segment Title' : 'Clip Label';
  metadataClientLabel.textContent = 'Client';
  metadataStoryLabel.textContent = isSegment ? 'Segment Meta' : 'Clip Meta';
  metadataNotesLabel.textContent = isSegment ? 'Segment Notes' : 'Clip Notes';
  metadataNameInput.placeholder = isSegment ? 'Verse handoff' : 'Intro reveal';
  metadataClientInput.placeholder = 'Launch recap';
  metadataStoryInput.placeholder = isSegment
    ? 'Why this segment exists in the story arc'
    : 'Open with the strongest emotional turn';
  metadataNotesInput.placeholder = isSegment
    ? 'Arrangement intent, segment direction, client notes...'
    : 'Direction for the arrangement, edit notes, client intent...';
}

export function renderMetadataEditor() {
  const target = getActiveMetadataTarget();
  if (!target) {
    metadataEmptyState.hidden = false;
    metadataEditorFields.hidden = true;
    metadataTargetType.textContent = 'Nothing selected';
    metadataTargetSummary.textContent = 'Choose a clip or anchored segment to edit client-facing metadata.';
    metadataNameInput.value = '';
    metadataClientInput.value = '';
    metadataStoryInput.value = '';
    metadataNotesInput.value = '';
    renderMetadataLabels('clip');
    setInputsDisabled(true);
    state.metadataEditor.type = null;
    state.metadataEditor.id = null;
    return;
  }

  const { label, summary } = getTargetDescriptor(target.type, target.item);
  metadataEmptyState.hidden = true;
  metadataEditorFields.hidden = false;
  renderMetadataLabels(target.type);
  metadataTargetType.textContent = `${label} Metadata`;
  metadataTargetSummary.textContent = summary;
  metadataNameInput.value = target.item.name || '';
  metadataClientInput.value = target.item.metadata?.client || '';
  metadataStoryInput.value = target.item.metadata?.story || '';
  metadataNotesInput.value = target.item.metadata?.notes || '';
  setInputsDisabled(false);
}