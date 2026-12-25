// Shared mutable state — imported and mutated by all modules.
export const state = {
  audioContext:  null,
  audioElement:  null,
  sourceNode:    null,
  objectUrl:     null,
  audioBuffer:   null,
  fileName:      '',
  pendingProject: null,

  zoom:          2,
  waveformWidth: 1200,

  // Selection in seconds
  selectionStart: 0,
  selectionEnd:   0,

  measureDraft: {
    measureAnchor: null,
    segmentLengthMeasures: 8,
    autoCalculateLength: true,
    segmentSpanEnd: null,
    inferredMeasureCount: null,
    correctedMeasureDuration: null,
    rawMeasureCount: null,
    isDraggingSegmentSpan: false,
    editingSegmentId: null,
  },

  measureGrid: {
    segments: [],
    measures: [],
    lastCreatedSegmentLabel: '',
    activeSegmentId: null,
    snapToMeasures: false,
    showMeasureNumbers: true,
    showSegmentBoundaries: true,
    segmentIdCounter: 1,
  },

  // Drag state
  dragMode:              null,   // null | 'create' | 'move' | 'in' | 'out'
  dragStartX:            0,
  dragStartSelectionStart: 0,
  dragStartSelectionEnd:   0,
  createAnchor:          0,

  segments:          [],
  segmentIdCounter:  1,
  activeSegmentId:   null,

  metadataEditor: {
    type: null,
    id: null,
  },

  animationFrameId:            null,
  arrangementAnimationFrameId: null,
  previewTimer:                null,
  arrangementSources:          [],
  arrangementPreviewState:     null,
};

export const MIN_SEGMENT_SECONDS = 0.15;
