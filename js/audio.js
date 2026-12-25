// Audio loading, element-based transport, and arrangement preview playback.
import { state, MIN_SEGMENT_SECONDS } from './state.js';
import { formatDetailedTime } from './helpers.js';
import {
  playBtn, pauseBtn, restartBtn, seekRange,
  setInNowBtn, setOutNowBtn, previewSelectionBtn, addSegmentBtn,
  previewArrangementBtn,
  clipLane, arrangementPlayhead,
  trackName, fileStat, statusStat, durationStat, sourceHint, arrangementHint,
} from './elements.js';
import { setSelection, updateTransportUI } from './timeline.js';
import { fitWaveformToTrack } from './waveform.js';
import { renderSegments, renderArrangement } from './segments.js';
import { resetMeasureGrid } from './measures.js';
import { applyPendingProjectIfReady } from './project.js';

// ── AudioContext ──────────────────────────────────────────────────────────────

export function ensureAudioContext() {
  if (!state.audioContext) {
    state.audioContext = new (window.AudioContext || window.webkitAudioContext)();
  }
}

function getArrangementDuration() {
  return state.segments.reduce((total, segment) => total + segment.duration, 0);
}

function getArrangementExportFileName() {
  const baseName = state.fileName ? state.fileName.replace(/\.[^.]+$/, '') : 'arrangement';
  return `${baseName}-arrangement.mp3`;
}

function downloadBlob(fileName, blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function float32ToInt16(samples) {
  const output = new Int16Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    output[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return output;
}

function encodeAudioBufferToMp3(audioBuffer, bitRate = 192) {
  const lame = window.lamejs;
  if (!lame?.Mp3Encoder) {
    throw new Error('MP3 encoder unavailable');
  }

  const channelCount = Math.max(1, Math.min(audioBuffer.numberOfChannels || 1, 2));
  const leftChannel = float32ToInt16(audioBuffer.getChannelData(0));
  const rightChannel = channelCount > 1
    ? float32ToInt16(audioBuffer.getChannelData(1))
    : null;

  const encoder = new lame.Mp3Encoder(channelCount, audioBuffer.sampleRate, bitRate);
  const blockSize = 1152;
  const mp3Chunks = [];

  for (let offset = 0; offset < leftChannel.length; offset += blockSize) {
    const leftChunk = leftChannel.subarray(offset, offset + blockSize);
    const rightChunk = rightChannel ? rightChannel.subarray(offset, offset + blockSize) : undefined;
    const encodedChunk = rightChunk ? encoder.encodeBuffer(leftChunk, rightChunk) : encoder.encodeBuffer(leftChunk);
    if (encodedChunk.length > 0) {
      mp3Chunks.push(new Uint8Array(encodedChunk));
    }
  }

  const flushedChunk = encoder.flush();
  if (flushedChunk.length > 0) {
    mp3Chunks.push(new Uint8Array(flushedChunk));
  }

  return new Blob(mp3Chunks, { type: 'audio/mpeg' });
}

// ── Arrangement preview teardown ──────────────────────────────────────────────

export function stopArrangementPreview(resetStatus = true) {
  state.arrangementSources.forEach(item => {
    try { item.source.stop(); }       catch (e) {}
    try { item.source.disconnect(); } catch (e) {}
  });
  state.arrangementSources     = [];
  state.arrangementPreviewState = null;

  if (state.previewTimer) { clearInterval(state.previewTimer); state.previewTimer = null; }
  if (state.arrangementAnimationFrameId) {
    cancelAnimationFrame(state.arrangementAnimationFrameId);
    state.arrangementAnimationFrameId = null;
  }

  arrangementPlayhead.style.left = '0px';
  clipLane.querySelectorAll('.clip-block').forEach(el => el.classList.remove('active'));
  if (resetStatus && state.audioBuffer) statusStat.textContent = 'Ready';
}

// ── File load ─────────────────────────────────────────────────────────────────

export async function loadFile(file) {
  stopArrangementPreview(false);
  if (state.animationFrameId) cancelAnimationFrame(state.animationFrameId);

  if (state.audioElement) { state.audioElement.pause(); state.audioElement.src = ''; state.audioElement.load(); }
  if (state.sourceNode)   { try { state.sourceNode.disconnect(); } catch (e) {} state.sourceNode = null; }
  if (state.objectUrl)    { URL.revokeObjectURL(state.objectUrl); state.objectUrl = null; }

  ensureAudioContext();
  state.fileName = file.name;

  const arrayBuffer  = await file.arrayBuffer();
  state.audioBuffer  = await state.audioContext.decodeAudioData(arrayBuffer.slice(0));

  state.objectUrl    = URL.createObjectURL(file);
  state.audioElement = new Audio();
  state.audioElement.preload = 'auto';
  state.audioElement.src     = state.objectUrl;

  state.sourceNode = state.audioContext.createMediaElementSource(state.audioElement);
  state.sourceNode.connect(state.audioContext.destination);

  state.audioElement.addEventListener('loadedmetadata', updateTransportUI);
  state.audioElement.addEventListener('timeupdate',     updateTransportUI);
  state.audioElement.addEventListener('ended', ()  => { statusStat.textContent = 'Ended'; });

  trackName.textContent    = file.name;
  fileStat.textContent     = file.name;
  durationStat.textContent = formatDetailedTime(state.audioBuffer.duration);
  statusStat.textContent   = 'Ready';

  seekRange.disabled          = false;
  playBtn.disabled             = false;
  pauseBtn.disabled            = false;
  restartBtn.disabled          = false;
  setInNowBtn.disabled         = false;
  setOutNowBtn.disabled        = false;
  previewSelectionBtn.disabled = false;
  addSegmentBtn.disabled       = false;

  state.segments          = [];
  state.segmentIdCounter  = 1;
  state.activeSegmentId   = null;
  resetMeasureGrid();
  renderSegments();
  renderArrangement();

  if (!applyPendingProjectIfReady()) {
    fitWaveformToTrack();
    setSelection(0, Math.min(8, state.audioBuffer.duration));
    updateTransportUI();
  }

  sourceHint.textContent    = 'Click-drag one true measure, save it, then choose how many consecutive measures belong in the segment.';
  arrangementHint.textContent = 'Saved clips appear here in performance order.';
}

// ── Transport ─────────────────────────────────────────────────────────────────

function animateSourcePlayback() {
  updateTransportUI();
  if (state.audioElement && !state.audioElement.paused) {
    state.animationFrameId = requestAnimationFrame(animateSourcePlayback);
  }
}

export async function playSource() {
  if (!state.audioElement) return;
  ensureAudioContext();
  stopArrangementPreview(false);
  if (state.audioContext.state === 'suspended') await state.audioContext.resume();
  await state.audioElement.play();
  statusStat.textContent = 'Playing Source';
  if (state.animationFrameId) cancelAnimationFrame(state.animationFrameId);
  animateSourcePlayback();
}

export function pauseSource() {
  if (!state.audioElement) return;
  state.audioElement.pause();
  if (state.animationFrameId) cancelAnimationFrame(state.animationFrameId);
  statusStat.textContent = 'Paused';
  updateTransportUI();
}

export function restartSource() {
  if (!state.audioElement) return;
  state.audioElement.currentTime = 0;
  updateTransportUI();
  statusStat.textContent = 'Ready';
}

export function syncSelectionToPlayhead(which) {
  if (!state.audioElement) return;
  const current = state.audioElement.currentTime || 0;
  if (which === 'in')  setSelection(current, state.selectionEnd);
  if (which === 'out') setSelection(state.selectionStart, current);
}

export function previewSelection() {
  if (!state.audioElement) return;
  stopArrangementPreview(false);
  state.audioElement.currentTime = state.selectionStart;
  playSource();
  statusStat.textContent = 'Previewing Clip';
  const stopAt = state.selectionEnd;
  const stopLoop = () => {
    if (!state.audioElement) return;
    if (state.audioElement.currentTime >= stopAt || state.audioElement.paused) {
      state.audioElement.pause();
      if (state.animationFrameId) cancelAnimationFrame(state.animationFrameId);
      statusStat.textContent = 'Ready';
      return;
    }
    requestAnimationFrame(stopLoop);
  };
  requestAnimationFrame(stopLoop);
}

// ── Arrangement preview ───────────────────────────────────────────────────────

export async function exportArrangementAsMp3() {
  if (!state.audioBuffer || !state.segments.length) return;

  stopArrangementPreview(false);
  if (state.audioElement) {
    state.audioElement.pause();
  }

  try {
    statusStat.textContent = 'Rendering Arrangement';

    const totalDuration = getArrangementDuration();
    const channelCount = Math.max(1, Math.min(state.audioBuffer.numberOfChannels || 1, 2));
    const sampleRate = state.audioBuffer.sampleRate;
    const frameCount = Math.max(1, Math.ceil(totalDuration * sampleRate));
    const offlineContext = new OfflineAudioContext(channelCount, frameCount, sampleRate);

    let cursor = 0;
    for (const segment of state.segments) {
      const source = offlineContext.createBufferSource();
      source.buffer = state.audioBuffer;
      source.connect(offlineContext.destination);
      source.start(cursor, segment.start, segment.duration);
      cursor += segment.duration;
    }

    const renderedBuffer = await offlineContext.startRendering();
    statusStat.textContent = 'Encoding MP3';

    const mp3Blob = encodeAudioBufferToMp3(renderedBuffer);
    downloadBlob(getArrangementExportFileName(), mp3Blob);
    statusStat.textContent = 'Arrangement MP3 Exported';
  } catch (error) {
    console.error(error);
    statusStat.textContent = 'Arrangement Export Failed';
  }
}

export async function previewArrangement() {
  if (!state.audioBuffer || !state.segments.length) return;
  ensureAudioContext();
  stopArrangementPreview(false);
  if (state.audioContext.state === 'suspended') await state.audioContext.resume();
  if (state.audioElement) state.audioElement.pause();

  const startAt = state.audioContext.currentTime + 0.04;
  let cursor    = 0;
  state.arrangementPreviewState = {
    startedAt:     startAt,
    totalDuration: state.segments.reduce((s, seg) => s + seg.duration, 0),
  };

  state.segments.forEach(segment => {
    const source   = state.audioContext.createBufferSource();
    source.buffer  = state.audioBuffer;
    source.connect(state.audioContext.destination);
    source.start(startAt + cursor, segment.start, segment.duration);
    state.arrangementSources.push({
      source,
      segmentId:   segment.id,
      startOffset: cursor,
      endOffset:   cursor + segment.duration,
    });
    cursor += segment.duration;
  });

  statusStat.textContent = 'Previewing Arrangement';
  const laneWidth = clipLane.clientWidth || 1000;

  const animateArr = () => {
    if (!state.arrangementPreviewState) return;
    const elapsed = Math.max(state.audioContext.currentTime - state.arrangementPreviewState.startedAt, 0);
    const total   = state.arrangementPreviewState.totalDuration;
    arrangementPlayhead.style.left = `${total ? Math.min(elapsed / total, 1) * laneWidth : 0}px`;

    clipLane.querySelectorAll('.clip-block').forEach(el => el.classList.remove('active'));
    const active = state.arrangementSources.find(item => elapsed >= item.startOffset && elapsed < item.endOffset);
    if (active) {
      const el = clipLane.querySelector(`.clip-block[data-id="${active.segmentId}"]`);
      if (el) el.classList.add('active');
    }

    if (elapsed >= total) { stopArrangementPreview(); return; }
    state.arrangementAnimationFrameId = requestAnimationFrame(animateArr);
  };

  animateArr();
  state.previewTimer = setTimeout(
    () => stopArrangementPreview(),
    (state.arrangementPreviewState.totalDuration + 0.1) * 1000
  );
}
