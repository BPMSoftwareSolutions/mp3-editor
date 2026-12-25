// Canvas waveform rendering, ruler building, and zoom management.
import { state } from './state.js';
import { formatDetailedTime, formatRulerTimecode } from './helpers.js';
import { waveformCanvas, waveformCtx, waveformZone, sourceRuler, measureRuler, sourceRulerPlayhead, timelineShell } from './elements.js';
import { getDuration, updateSelectionUI, updateTransportUI } from './timeline.js';
import { renderAllMeasureUI } from './measures.js';

const SOURCE_RULER_STEPS = [1 / 30, 1 / 15, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 15, 30];

function pickStep(targetSeconds, steps) {
  for (const step of steps) {
    if (step >= targetSeconds) return step;
  }

  return steps.at(-1);
}

function getSourceRulerScale(duration, pixelWidth) {
  const pxPerSecond = pixelWidth / duration;
  const majorEvery = pickStep(140 / pxPerSecond, SOURCE_RULER_STEPS);
  const minorCandidates = SOURCE_RULER_STEPS.filter((step) => step < majorEvery);
  const minorEvery = minorCandidates.length
    ? pickStep(20 / pxPerSecond, minorCandidates)
    : Math.max(majorEvery / 2, 1 / 60);

  return { majorEvery, minorEvery };
}

function getArrangementRulerScale(duration) {
  const majorEvery = duration <= 30 ? 2 : duration <= 90 ? 4 : duration <= 180 ? 8 : 15;
  return {
    majorEvery,
    minorEvery: Math.max(majorEvery / 8, 0.25),
  };
}

// ── Waveform canvas drawing ───────────────────────────────────────────────────

export function drawWaveform() {
  const width  = waveformCanvas.width;
  const height = waveformCanvas.height;

  waveformCtx.clearRect(0, 0, width, height);
  waveformCtx.fillStyle = '#09101f';
  waveformCtx.fillRect(0, 0, width, height);

  // Vertical grid lines
  waveformCtx.strokeStyle = 'rgba(124, 156, 255, 0.08)';
  for (let x = 0; x <= width; x += 80) {
    waveformCtx.beginPath();
    waveformCtx.moveTo(x, 0);
    waveformCtx.lineTo(x, height);
    waveformCtx.stroke();
  }

  // Horizontal grid lines
  waveformCtx.strokeStyle = 'rgba(124, 156, 255, 0.06)';
  for (let y = 0; y <= height; y += 44) {
    waveformCtx.beginPath();
    waveformCtx.moveTo(0, y);
    waveformCtx.lineTo(width, y);
    waveformCtx.stroke();
  }

  if (!state.audioBuffer) {
    waveformCtx.fillStyle = 'rgba(153, 168, 214, 0.92)';
    waveformCtx.font = '16px Arial';
    waveformCtx.fillText('Load an MP3 to render a waveform and start cutting clips.', 24, 34);
    return;
  }

  const samples = state.audioBuffer.getChannelData(0);
  const mid     = height / 2;
  const step    = Math.ceil(samples.length / width);
  const amp     = height * 0.36;

  waveformCtx.strokeStyle = 'rgba(102, 227, 196, 0.95)';
  waveformCtx.lineWidth   = 1;
  waveformCtx.beginPath();

  for (let x = 0; x < width; x++) {
    let min =  1;
    let max = -1;
    const s = x * step;
    const e = Math.min(s + step, samples.length);
    for (let i = s; i < e; i++) {
      const v = samples[i];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    waveformCtx.moveTo(x, mid + min * amp);
    waveformCtx.lineTo(x, mid + max * amp);
  }
  waveformCtx.stroke();

  // Center line
  waveformCtx.strokeStyle = 'rgba(124, 156, 255, 0.28)';
  waveformCtx.lineWidth   = 1;
  waveformCtx.beginPath();
  waveformCtx.moveTo(0, mid);
  waveformCtx.lineTo(width, mid);
  waveformCtx.stroke();
}

// ── Ruler building ────────────────────────────────────────────────────────────

export function buildRuler(container, duration, pixelWidth, isArrangement = false) {
  const preservedChildren = [];
  if (!isArrangement && container === sourceRuler && sourceRulerPlayhead) {
    preservedChildren.push(sourceRulerPlayhead);
  }

  container.replaceChildren();
  if (!duration) return;

  const { majorEvery, minorEvery } = isArrangement
    ? getArrangementRulerScale(duration)
    : getSourceRulerScale(duration, pixelWidth);
  const fragment = document.createDocumentFragment();
  const epsilon = minorEvery / 10;

  for (let index = 0; ; index += 1) {
    const t = index * minorEvery;
    if (t > duration + epsilon) break;
    const x      = (t / duration) * pixelWidth;
    const isMajor = Math.abs((t / majorEvery) - Math.round(t / majorEvery)) < 0.001;

    const mark = document.createElement('div');
    mark.className  = isMajor ? (isArrangement ? 'arr-ruler-mark' : 'ruler-mark') : 'ruler-submark';
    mark.style.left = `${x}px`;
    fragment.appendChild(mark);

    if (isMajor) {
      const label = document.createElement('div');
      label.className  = isArrangement ? 'arr-ruler-label' : 'ruler-label';
      label.style.left = `${x}px`;
      label.textContent = isArrangement ? formatDetailedTime(t) : formatRulerTimecode(t);
      fragment.appendChild(label);
    }
  }

  container.appendChild(fragment);
  for (const child of preservedChildren) {
    container.appendChild(child);
  }
}

// ── Width / zoom management ───────────────────────────────────────────────────

export function setWaveformWidth(nextWidth) {
  const shellWidth = Math.max(Math.floor(timelineShell?.clientWidth || 0), 1000);
  state.waveformWidth = Math.max(shellWidth, Math.round(nextWidth));

  waveformCanvas.width        = state.waveformWidth;
  waveformCanvas.style.width  = `${state.waveformWidth}px`;
  waveformZone.style.width    = `${state.waveformWidth}px`;
  sourceRuler.style.width     = `${state.waveformWidth}px`;
  measureRuler.style.width    = `${state.waveformWidth}px`;

  drawWaveform();
  buildRuler(sourceRuler, getDuration(), state.waveformWidth, false);
  updateSelectionUI();
  updateTransportUI();
  renderAllMeasureUI();
  document.dispatchEvent(new CustomEvent('waveformviewportchange'));
}

export function fitWaveformToTrack() {
  const duration = getDuration();
  if (!duration) return;
  const shellWidth = Math.max(Math.floor(timelineShell?.clientWidth || 0), 1000);
  const fitted     = Math.max(shellWidth, Math.round(duration * 24 * state.zoom));
  setWaveformWidth(fitted);
}
