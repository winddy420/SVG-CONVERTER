const svgNS = 'http://www.w3.org/2000/svg';
let jobCounter = 0;

const state = {
  queue: [],
  jobs: new Map(),
  livePreview: true,
  processing: false,
};

const fileInput = document.getElementById('fileInput');
const dropZone = document.getElementById('dropZone');
const convertAllBtn = document.getElementById('convertAll');
const exportAllBtn = document.getElementById('exportAll');
const queueInfo = document.getElementById('queueInfo');
const jobsRoot = document.getElementById('jobs');
const jobTemplate = document.getElementById('jobTemplate');
const livePreviewToggle = document.getElementById('livePreviewToggle');
const resetBtn = document.getElementById('resetApp');
const exportModal = document.getElementById('exportModal');
const exportForm = document.getElementById('exportForm');
const exportConfirmBtn = document.querySelector('[data-export="confirm"]');
const exportCancelBtn = document.querySelector('[data-export="cancel"]');
const exportSpinner = document.querySelector('[data-export-spinner]');

fileInput.addEventListener('change', (event) => handleFiles(event.target.files));
dropZone.addEventListener('dragover', (event) => {
  event.preventDefault();
  dropZone.classList.add('dragover');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
dropZone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropZone.classList.remove('dragover');
  if (event.dataTransfer?.files?.length) {
    handleFiles(event.dataTransfer.files);
  }
});

convertAllBtn.addEventListener('click', () => processQueue());
exportAllBtn.addEventListener('click', () => openExportModal());
livePreviewToggle.addEventListener('change', (event) => {
  state.livePreview = event.target.checked;
  jobsRoot.querySelectorAll('.preview.result').forEach((node) => {
    node.style.display = state.livePreview ? '' : 'none';
  });
});
resetBtn.addEventListener('click', () => resetApp());
exportCancelBtn?.addEventListener('click', () => closeExportModal());
exportModal?.addEventListener('click', (event) => {
  if (event.target === exportModal) closeExportModal();
});
exportConfirmBtn?.addEventListener('click', () => handleExportRequest());

document.addEventListener('click', (event) => {
  const action = event.target?.dataset?.action;
  if (!action) return;
  const jobNode = event.target.closest('.job');
  if (!jobNode) return;
  const job = state.jobs.get(jobNode.dataset.id);
  if (!job) return;

  switch (action) {
    case 'revector':
      toggleTuner(job);
      break;
    case 'download':
      if (job.svgString) downloadSvg(job.svgString, job.file.name.replace(/\.[^.]+$/, '') + '.svg');
      break;
    case 'toggle-original':
      toggleOriginal(job);
      break;
    case 'close-original':
      toggleOriginal(job, false);
      break;
    default:
      break;
  }
});

document.addEventListener('click', (event) => {
  const overlay = event.target.closest('.original-overlay');
  if (!overlay) return;
  if (event.target === overlay) {
    const jobNode = overlay.closest('.job');
    if (!jobNode) return;
    const job = state.jobs.get(jobNode.dataset.id);
    if (!job) return;
    toggleOriginal(job, false);
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  state.jobs.forEach((job) => toggleOriginal(job, false));
});

document.addEventListener('input', (event) => {
  const tuneKey = event.target?.dataset?.tune;
  if (!tuneKey) return;
  const jobNode = event.target.closest('.job');
  if (!jobNode) return;
  const job = state.jobs.get(jobNode.dataset.id);
  if (!job) return;
  const value = parseTuneValue(tuneKey, event.target.value, event.target);
  job.options[tuneKey] = value;
  updateTuneOutput(event.target, value);
  if (tuneKey === 'engine') {
    applyEngineVisibility(job.card, value);
  }
  scheduleAutoVectorize(job);
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (!target.matches('[data-zoom-control]')) return;
  const jobNode = target.closest('.job');
  if (!jobNode) return;
  const job = state.jobs.get(jobNode.dataset.id);
  if (!job) return;
  setJobZoom(job, Number(target.value));
});

document.addEventListener('click', (event) => {
  const editorTarget = event.target?.dataset?.editor;
  if (!editorTarget) return;
  const jobNode = event.target.closest('.job');
  const job = state.jobs.get(jobNode.dataset.id);
  if (!job) return;

  if (editorTarget === 'delete' && job.selectedPath) {
    job.selectedPath.remove();
    job.selectedPath = null;
    hideEditor(job);
    job.svgString = serializeSvg(job.svgElement);
  } else if (editorTarget === 'duplicate' && job.selectedPath) {
    const clone = job.selectedPath.cloneNode(true);
    clone.removeAttribute('data-selected');
    job.svgElement.appendChild(clone);
    selectPath(job, clone);
    job.svgString = serializeSvg(job.svgElement);
  } else if (editorTarget === 'deselect') {
    deselectPath(job);
  }
});

function handleFiles(fileList) {
  const imageNamePattern = /\.(apng|avif|bmp|gif|heic|heif|jpe?g|png|webp)$/i;
  const newFiles = Array.from(fileList).filter(
    (file) => file.type.startsWith('image/') || imageNamePattern.test(file.name),
  );
  if (!newFiles.length) return;
  newFiles.forEach((file) => queueJob(file));
  updateQueueInfo();
  processQueue();
}

function queueJob(file) {
  const initialOptions = readSettings();
  const id = `${Date.now()}-${++jobCounter}`;
  const job = {
    id,
    file,
    status: 'pending',
    options: initialOptions,
    card: renderJobCard(file, id, initialOptions),
    svgString: null,
    svgElement: null,
    selectedPath: null,
    tuneTimer: null,
    autoTuneDirty: false,
    zoom: 100,
    baseWidth: null,
    baseHeight: null,
  };
  state.jobs.set(id, job);
  state.queue.push(job);
  prepareOriginalPreview(job).catch((error) => console.error(error));
  setJobZoom(job, job.zoom);
  toggleOriginal(job, false, true);
}

function readSettings() {
  return {
    colors: 8,
    blur: 1,
    detail: 25,
    smoothing: 1.25,
    maxDimension: 1024,
    potraceThreshold: 180,
    engine: 'imagetracer',
  };
}

function renderJobCard(file, id, options) {
  const node = jobTemplate.content.firstElementChild.cloneNode(true);
  node.dataset.id = id;
  node.querySelector('.job-title').textContent = file.name;
  node.querySelector('.job-meta').textContent = `${formatBytes(file.size)}`;
  node.querySelector('.status-pill').textContent = 'Queued';
  node.querySelector('.job-stats').textContent = 'Awaiting conversion';
  node.querySelector('[data-action="download"]').disabled = true;
  const tunerInputs = node.querySelectorAll('[data-tune]');
  const settings = options || readSettings();
  tunerInputs.forEach((input) => {
    input.value = settings[input.dataset.tune];
    updateTuneOutput(input, settings[input.dataset.tune]);
  });
  jobsRoot.prepend(node);
  return node;
}

async function prepareOriginalPreview(job) {
  const canvas = job.card.querySelector('.original-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const { image, dispose } = await loadImageBitmap(job.file);
  const { width, height } = limitDimensions(image.width, image.height, 320);
  canvas.width = width;
  canvas.height = height;
  ctx.drawImage(image, 0, 0, width, height);
  job.card.querySelector('.job-meta').textContent = `${image.width}×${image.height}px · ${formatBytes(job.file.size)}`;
  dispose();
}

async function processQueue() {
  if (!state.queue.length || state.processing) return;
  state.processing = true;
  convertAllBtn.disabled = true;
  for (const job of [...state.queue]) {
    await vectorizeJob(job);
  }
  state.processing = false;
  convertAllBtn.disabled = false;
}

function updateQueueInfo() {
  const pending = state.queue.length;
  const total = state.jobs.size;
  queueInfo.textContent = pending
    ? `${pending} image${pending === 1 ? '' : 's'} pending out of ${total}`
    : `${total} image${total === 1 ? '' : 's'} ready`;
}

async function vectorizeJob(job, overrides) {
  const started = performance.now();
  job.status = 'processing';
  setJobStatus(job, 'Processing', 'processing');
  const options = { ...job.options, ...overrides };
  job.options = options;
  try {
    const { image, dispose } = await loadImageBitmap(job.file);
    const { canvas, imageData } = rasterizeBitmap(image, options.blur, options.maxDimension);
    dispose();
    let statsText = '';
    if (options.engine === 'imagetracer' && typeof ImageTracer !== 'undefined') {
      const tracerPayload = vectorizeWithImageTracer(imageData, options);
      if (!tracerPayload.element) {
        throw new Error('ImageTracer failed to produce SVG output.');
      }
      deselectPath(job);
      job.svgString = tracerPayload.string;
      job.svgElement = tracerPayload.element;
      normalizeSvg(job.svgElement, canvas.width, canvas.height);
      job.baseWidth = canvas.width;
      job.baseHeight = canvas.height;
      statsText = tracerPayload.stats;
    } else if (options.engine === 'potrace') {
      const potracePayload = await vectorizeWithPotrace(canvas, options);
      if (!potracePayload.element) {
        throw new Error('Potrace failed to produce SVG output.');
      }
      deselectPath(job);
      job.svgString = potracePayload.string;
      job.svgElement = potracePayload.element;
      normalizeSvg(job.svgElement, canvas.width, canvas.height);
      job.baseWidth = canvas.width;
      job.baseHeight = canvas.height;
      statsText = potracePayload.stats;
    } else {
      throw new Error('Unsupported trace engine.');
    }
    const host = job.card.querySelector('.svg-host');
    host.innerHTML = '';
    host.appendChild(job.svgElement);
    applyZoom(job);
    toggleOriginal(job, false);
    job.card.querySelector('.preview.result').style.display = state.livePreview ? '' : 'none';
    attachPathInteractions(job);
    syncTuner(job);
    job.card.dataset.state = 'done';
    const elapsed = performance.now() - started;
    job.card.querySelector('.job-stats').textContent = `${statsText} · ${formatDuration(elapsed)}`;
    job.card.querySelector('[data-action="download"]').disabled = false;
    job.status = 'ready';
    setJobStatus(job, 'Ready', 'ready');
  } catch (error) {
    console.error(error);
    setJobStatus(job, 'Failed', 'error');
    job.card.querySelector('.job-stats').textContent = error.message;
    job.status = 'error';
  } finally {
    removeJobFromQueue(job);
    if (job.autoTuneDirty && !job.tuneTimer) {
      scheduleAutoVectorize(job);
    }
  }
}

function rasterizeBitmap(bitmap, blurRadius = 0, maxDimension = 1024) {
  const limit = Math.max(256, maxDimension || 1024);
  const { width, height } = limitDimensions(bitmap.width, bitmap.height, limit);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (blurRadius > 0) {
    ctx.filter = `blur(${blurRadius}px)`;
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  return { canvas, imageData };
}

function quantize(imageData, colorCount) {
  const { data } = imageData;
  const pixelCount = data.length / 4;
  const sampleStride = Math.max(1, Math.floor(pixelCount / 6000));
  const samples = [];
  for (let i = 0; i < pixelCount; i += sampleStride) {
    const idx = i * 4;
    samples.push([data[idx], data[idx + 1], data[idx + 2]]);
  }
  const palette = initCentroids(samples, colorCount);
  const maxIterations = 8;
  for (let iter = 0; iter < maxIterations; iter++) {
    const sums = Array.from({ length: palette.length }, () => [0, 0, 0, 0]);
    for (const sample of samples) {
      const label = nearestColor(sample, palette);
      sums[label][0] += sample[0];
      sums[label][1] += sample[1];
      sums[label][2] += sample[2];
      sums[label][3] += 1;
    }
    sums.forEach((sum, index) => {
      if (sum[3] === 0) return;
      palette[index] = [
        Math.round(sum[0] / sum[3]),
        Math.round(sum[1] / sum[3]),
        Math.round(sum[2] / sum[3]),
      ];
    });
  }

  const labels = new Uint16Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    labels[i] = nearestColor([data[idx], data[idx + 1], data[idx + 2]], palette);
  }
  return { palette, labels };
}

function initCentroids(samples, colorCount) {
  const palette = [];
  for (let i = 0; i < colorCount; i++) {
    const pick = samples[Math.floor(Math.random() * samples.length)] ?? [0, 0, 0];
    palette.push([...pick]);
  }
  return palette;
}

function nearestColor(rgb, palette) {
  let best = 0;
  let bestScore = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const cand = palette[i];
    const dr = rgb[0] - cand[0];
    const dg = rgb[1] - cand[1];
    const db = rgb[2] - cand[2];
    const score = dr * dr + dg * dg + db * db;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

function mergeSmallRegions(labels, width, height, minSize) {
  if (!minSize) return;
  const visited = new Uint8Array(labels.length);
  const neighbors = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (visited[index]) continue;
      const label = labels[index];
      const queue = [index];
      const region = [];
      const touches = new Map();
      visited[index] = 1;
      while (queue.length) {
        const current = queue.pop();
        region.push(current);
        const cx = current % width;
        const cy = Math.floor(current / width);
        for (const [dx, dy] of neighbors) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const ni = ny * width + nx;
          if (labels[ni] === label && !visited[ni]) {
            visited[ni] = 1;
            queue.push(ni);
          } else if (labels[ni] !== label) {
            const hits = touches.get(labels[ni]) ?? 0;
            touches.set(labels[ni], hits + 1);
          }
        }
      }
      if (region.length < minSize && touches.size) {
        let adoptLabel = label;
        let score = 0;
        for (const [adjLabel, hits] of touches) {
          if (hits > score) {
            score = hits;
            adoptLabel = adjLabel;
          }
        }
        region.forEach((idx) => {
          labels[idx] = adoptLabel;
        });
      }
    }
  }
}

function traceVectors(labels, width, height, options) {
  const seen = new Set();
  const order = [];
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i];
    if (!seen.has(label)) {
      seen.add(label);
      order.push(label);
    }
  }

  const paths = [];
  order.forEach((label) => {
    const contours = traceLabelContours(labels, width, height, label);
    contours.forEach((points) => {
      if (points.length < 3) return;
      const simplified = simplifyPath(points, options.smoothing);
      const d = pointsToPath(simplified);
      const area = polygonArea(simplified);
      if (Math.abs(area) < options.detail) return;
      paths.push({ d, label, area });
    });
  });
  return { paths };
}

function traceLabelContours(labels, width, height, targetLabel) {
  const sampling = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return 0;
    return labels[y * width + x] === targetLabel ? 1 : 0;
  };

  const keyOf = (pt) => `${pt[0].toFixed(3)},${pt[1].toFixed(3)}`;
  const segments = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = sampling(x, y);
      const b = sampling(x + 1, y);
      const c = sampling(x + 1, y + 1);
      const d = sampling(x, y + 1);
      const idx = (a << 3) | (b << 2) | (c << 1) | d;
      marchingSquares(idx, x, y).forEach((segment) => {
        segments.push({ start: segment[0], end: segment[1], used: false });
      });
    }
  }

  const adjacency = new Map();
  segments.forEach((segment) => {
    const startKey = keyOf(segment.start);
    const endKey = keyOf(segment.end);
    if (!adjacency.has(startKey)) adjacency.set(startKey, []);
    if (!adjacency.has(endKey)) adjacency.set(endKey, []);
    adjacency.get(startKey).push({ edge: segment, origin: 'start' });
    adjacency.get(endKey).push({ edge: segment, origin: 'end' });
  });

  const contours = [];
  segments.forEach((segment) => {
    if (segment.used) return;
    const path = followContour(segment, adjacency, keyOf);
    if (path.length > 2) contours.push(path);
  });
  return contours;
}

function followContour(startEdge, adjacency, keyOf) {
  const path = [startEdge.start.slice()];
  startEdge.used = true;
  let currentPoint = startEdge.end;
  path.push(currentPoint.slice());
  let guard = 0;
  while (guard++ < 20000) {
    const options = adjacency.get(keyOf(currentPoint)) || [];
    const nextEntry = options.find((entry) => !entry.edge.used);
    if (!nextEntry) break;
    nextEntry.edge.used = true;
    currentPoint = nextEntry.origin === 'start' ? nextEntry.edge.end : nextEntry.edge.start;
    if (samePoint(currentPoint, path[0])) {
      path.push(path[0]);
      break;
    }
    path.push(currentPoint.slice());
  }
  return path;
}

function marchingSquares(code, x, y) {
  const segments = [];
  const mid = {
    top: [x + 0.5, y],
    right: [x + 1, y + 0.5],
    bottom: [x + 0.5, y + 1],
    left: [x, y + 0.5],
  };
  switch (code) {
    case 0:
    case 15:
      break;
    case 1:
      segments.push([mid.bottom, mid.left]);
      break;
    case 2:
      segments.push([mid.right, mid.bottom]);
      break;
    case 3:
      segments.push([mid.right, mid.left]);
      break;
    case 4:
      segments.push([mid.top, mid.right]);
      break;
    case 5:
      segments.push([mid.top, mid.left]);
      segments.push([mid.right, mid.bottom]);
      break;
    case 6:
      segments.push([mid.top, mid.bottom]);
      break;
    case 7:
      segments.push([mid.top, mid.left]);
      break;
    case 8:
      segments.push([mid.left, mid.top]);
      break;
    case 9:
      segments.push([mid.bottom, mid.top]);
      break;
    case 10:
      segments.push([mid.left, mid.right]);
      break;
    case 11:
      segments.push([mid.bottom, mid.right]);
      break;
    case 12:
      segments.push([mid.left, mid.bottom]);
      break;
    case 13:
      segments.push([mid.right, mid.bottom]);
      break;
    case 14:
      segments.push([mid.left, mid.right]);
      break;
    default:
      break;
  }
  return segments;
}

function simplifyPath(points, tolerance = 1) {
  if (points.length <= 2) return points;
  const sqTolerance = tolerance * tolerance;
  return simplifyDouglasPeucker(points, sqTolerance);
}

function simplifyDouglasPeucker(points, sqTolerance) {
  if (points.length <= 2) return points.slice();
  const first = points[0];
  const last = points[points.length - 1];
  let index = -1;
  let maxDist = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const dist = pointLineDistanceSq(points[i], first, last);
    if (dist > maxDist) {
      index = i;
      maxDist = dist;
    }
  }
  if (maxDist > sqTolerance) {
    const left = simplifyDouglasPeucker(points.slice(0, index + 1), sqTolerance);
    const right = simplifyDouglasPeucker(points.slice(index), sqTolerance);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

function pointLineDistanceSq(point, start, end) {
  const ax = end[0] - start[0];
  const ay = end[1] - start[1];
  const lengthSq = ax * ax + ay * ay;
  if (lengthSq === 0) {
    const dx = point[0] - start[0];
    const dy = point[1] - start[1];
    return dx * dx + dy * dy;
  }
  let t = ((point[0] - start[0]) * ax + (point[1] - start[1]) * ay) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  const projX = start[0] + t * ax;
  const projY = start[1] + t * ay;
  const dx = point[0] - projX;
  const dy = point[1] - projY;
  return dx * dx + dy * dy;
}

function pointsToPath(points) {
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length; i++) {
    d += ` L ${points[i][0]} ${points[i][1]}`;
  }
  d += ' Z';
  return d;
}

function polygonArea(points) {
  let area = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i][0];
    const yi = points[i][1];
    const xj = points[j][0];
    const yj = points[j][1];
    area += (xj + xi) * (yj - yi);
  }
  return area / 2;
}

function buildSvg(vectorData, palette, width, height) {
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  svg.setAttribute('xmlns', svgNS);
  const grouped = new Map();
  vectorData.paths.forEach((path) => {
    if (!grouped.has(path.label)) grouped.set(path.label, []);
    grouped.get(path.label).push(path);
  });
  Array.from(grouped.entries())
    .sort(([, pathsA], [, pathsB]) => {
      const areaA = pathsA.reduce((sum, item) => sum + Math.abs(item.area), 0);
      const areaB = pathsB.reduce((sum, item) => sum + Math.abs(item.area), 0);
      return areaA - areaB;
    })
    .forEach(([label, paths], idx) => {
      const fill = palette[label] ? rgbToHex(palette[label]) : '#000';
      const node = document.createElementNS(svgNS, 'path');
      node.setAttribute(
        'd',
        paths
          .sort((a, b) => Math.abs(a.area) - Math.abs(b.area))
          .map((path) => path.d)
          .join(' '),
      );
      node.setAttribute('fill', fill);
      node.setAttribute('stroke', 'none');
      node.dataset.index = String(idx);
      node.dataset.pathCount = String(paths.length);
      svg.appendChild(node);
    });
  const string = serializeSvg(svg);
  return { element: svg, string };
}

function attachPathInteractions(job) {
  job.svgElement.addEventListener('click', (event) => {
    if (event.target.nodeName !== 'path') return;
    selectPath(job, event.target);
  });
}

function selectPath(job, path) {
  deselectPath(job);
  path.dataset.selected = 'true';
  job.selectedPath = path;
}

function deselectPath(job) {
  if (job?.selectedPath) {
    job.selectedPath.removeAttribute('data-selected');
    job.selectedPath = null;
  }
}

function rgbToHex(rgb) {
  if (!rgb) return '#000000';
  return (
    '#' +
    [rgb[0], rgb[1], rgb[2]]
      .map((value) => {
        const hex = value.toString(16);
        return hex.length === 1 ? `0${hex}` : hex;
      })
      .join('')
  );
}

function rgbToHexFromComputed(value) {
  if (!value) return '#000000';
  if (value.startsWith('#')) return value;
  const match = value.match(/rgb[a]?\(([^)]+)\)/i);
  if (!match) return '#000000';
  const parts = match[1].split(',').map((part) => Number(part.trim()));
  return rgbToHex(parts);
}

function serializeSvg(svg) {
  const serializer = new XMLSerializer();
  return serializer.serializeToString(svg);
}

function downloadSvg(content, filename) {
  const blob = new Blob([content], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function openExportModal() {
  if (!exportModal) return;
  if (!state.jobs.size) return;
  exportModal.hidden = false;
  hideExportSpinner();
}

function closeExportModal() {
  if (!exportModal) return;
  exportModal.hidden = true;
  hideExportSpinner();
  if (exportConfirmBtn) {
    exportConfirmBtn.disabled = false;
    exportConfirmBtn.textContent = 'Download ZIP';
  }
}

function showExportSpinner() {
  if (exportSpinner) exportSpinner.hidden = false;
  if (exportConfirmBtn) {
    exportConfirmBtn.disabled = true;
    exportConfirmBtn.textContent = 'Preparing...';
  }
}

function hideExportSpinner() {
  if (exportSpinner) exportSpinner.hidden = true;
}

async function handleExportRequest() {
  if (!exportForm) return;
  const data = new FormData(exportForm);
  let formats = data.getAll('formats');
  if (!formats.length) {
    formats = ['svg'];
  }
  try {
    showExportSpinner();
    const blob = await buildExportZip(formats);
    const filename = `vector-export-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`;
    downloadBlob(blob, filename);
    closeExportModal();
  } catch (error) {
    console.error(error);
    alert(error.message || 'Failed to export.');
    hideExportSpinner();
    if (exportConfirmBtn) {
      exportConfirmBtn.disabled = false;
      exportConfirmBtn.textContent = 'Download ZIP';
    }
  }
}

async function buildExportZip(formats) {
  if (!window.JSZip) {
    throw new Error('JSZip is not available.');
  }
  const jobs = Array.from(state.jobs.values()).filter((job) => job.svgString);
  if (!jobs.length) {
    throw new Error('No completed vectors to export.');
  }
  const zip = new window.JSZip();
  const folders = {};
  formats.forEach((format) => {
    folders[format] = zip.folder(format.toUpperCase());
  });
  for (const job of jobs) {
    const baseName = sanitizeFilename(job.file.name.replace(/\.[^.]+$/, '')) || 'image';
    if (formats.includes('svg')) {
      folders.svg.file(`${baseName}.svg`, job.svgString);
    }
    if (formats.includes('png')) {
      const pngBlob = await rasterizeSvg(job, 'image/png');
      folders.png.file(`${baseName}.png`, pngBlob);
    }
    if (formats.includes('jpg')) {
      const jpgBlob = await rasterizeSvg(job, 'image/jpeg');
      folders.jpg.file(`${baseName}.jpg`, jpgBlob);
    }
    if (formats.includes('eps')) {
      const epsContent = generateEps(job);
      folders.eps.file(`${baseName}.eps`, epsContent);
    }
    if (formats.includes('dxf')) {
      const dxfContent = generateDxf(job);
      folders.dxf.file(`${baseName}.dxf`, dxfContent);
    }
  }
  return zip.generateAsync({ type: 'blob' });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function setJobStatus(job, label, stateName) {
  const pill = job.card.querySelector('.status-pill');
  pill.textContent = label;
  job.card.dataset.state = stateName;
}

function limitDimensions(width, height, maxDim) {
  const ratio = Math.min(1, maxDim / Math.max(width, height));
  return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}

function formatDuration(ms) {
  if (ms < 1000) return `${ms | 0} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatBytes(size) {
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = size;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function samePoint(a, b) {
  return Math.abs(a[0] - b[0]) < 1e-3 && Math.abs(a[1] - b[1]) < 1e-3;
}

function toggleTuner(job, show) {
  const tuner = job.card.querySelector('.job-tuner');
  if (!tuner) return;
  const button = job.card.querySelector('[data-action="revector"]');
  const next = typeof show === 'boolean' ? show : tuner.hidden;
  tuner.hidden = !next;
  if (button) {
    button.textContent = tuner.hidden ? 'Show Tuner' : 'Hide Tuner';
    button.classList.toggle('accent', tuner.hidden);
  }
}

function toggleOriginal(job, show, silent) {
  const overlay = job.card.querySelector('.original-overlay');
  const button = job.card.querySelector('[data-action="toggle-original"]');
  if (!overlay) return;
  const wasHidden = overlay.hidden;
  const next = typeof show === 'boolean' ? show : wasHidden;
  overlay.hidden = !next;
  if (button && (!silent || wasHidden !== overlay.hidden)) {
    button.textContent = next ? 'Hide Original' : 'View Original';
    button.classList.toggle('active', next);
    button.setAttribute('aria-pressed', next ? 'true' : 'false');
  } else if (button) {
    button.classList.toggle('active', !overlay.hidden);
    button.setAttribute('aria-pressed', overlay.hidden ? 'false' : 'true');
  }
}

function syncTuner(job) {
  const fields = job.card.querySelectorAll('[data-tune]');
  fields.forEach((field) => {
    const key = field.dataset.tune;
    if (job.options[key] !== undefined) {
      field.value = job.options[key];
      updateTuneOutput(field, job.options[key]);
    }
  });
  applyEngineVisibility(job.card, job.options.engine);
}

function applyEngineVisibility(root, engine) {
  if (!root) return;
  const active = engine || 'imagetracer';
  root.querySelectorAll('[data-engine-scope]').forEach((node) => {
    const scope = node.dataset.engineScope || 'all';
    node.hidden = !(scope === 'all' || scope === active);
  });
}

function vectorizeWithImageTracer(imageData, options) {
  if (typeof ImageTracer === 'undefined') {
    throw new Error('ImageTracer.js is not available.');
  }
  const tracerOptions = {
    numberofcolors: Math.max(2, options.colors || 8),
    pathomit: Math.max(1, options.detail || 1),
    blur: Math.max(0, options.blur || 0),
    ltres: Math.max(0.01, (options.smoothing || 1) * 0.5),
    qtres: Math.max(0.01, (options.smoothing || 1) * 0.5),
    linefilter: true,
    rightangleenhance: true,
    roundcoords: 3,
  };
  const svgString = ImageTracer.imagedataToSVG(imageData, tracerOptions);
  const svgElement = svgFromString(svgString);
  const pathCount = svgElement ? svgElement.querySelectorAll('path').length : 0;
  return {
    string: svgString,
    element: svgElement,
    stats: `${tracerOptions.numberofcolors} colors · ${pathCount} paths`,
  };
}

async function vectorizeWithPotrace(canvas, options) {
  const loadFromCanvas = await ensurePotraceReady();
  const working = preparePotraceCanvas(canvas, options?.potraceThreshold);
  const svgString = await loadFromCanvas(working);
  const svgElement = svgFromString(svgString);
  const pathCount = svgElement ? svgElement.querySelectorAll('path').length : 0;
  return {
    string: svgString,
    element: svgElement,
    stats: `${pathCount} paths (Potrace)`,
  };
}

async function ensurePotraceReady() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (window.Potrace?.loadFromCanvas) {
      return window.Potrace.loadFromCanvas;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Potrace WASM is still loading. Please try again in a moment.');
}

function preparePotraceCanvas(sourceCanvas, threshold = 180) {
  const working = document.createElement('canvas');
  working.width = sourceCanvas.width;
  working.height = sourceCanvas.height;
  const ctx = working.getContext('2d');
  ctx.drawImage(sourceCanvas, 0, 0);
  const level = Number.isFinite(threshold) ? Math.max(0, Math.min(255, threshold)) : 180;
  if (Number.isFinite(level)) {
    const imageData = ctx.getImageData(0, 0, working.width, working.height);
    const { data } = imageData;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      const value = luminance < level ? 0 : 255;
      data[i] = value;
      data[i + 1] = value;
      data[i + 2] = value;
      data[i + 3] = 255;
    }
    ctx.putImageData(imageData, 0, 0);
  }
  return working;
}

function svgFromString(svgString) {
  if (!svgString) return null;
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgString, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.nodeName !== 'svg') return null;
  return document.importNode(svg, true);
}

function normalizeSvg(svg, width, height) {
  if (!svg) return;
  if (!svg.getAttribute('viewBox')) {
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.style.width = '100%';
  svg.style.height = 'auto';
}

async function loadImageBitmap(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        image: bitmap,
        dispose: () => {
          if (typeof bitmap.close === 'function') bitmap.close();
        },
      };
    } catch (error) {
      console.warn('createImageBitmap failed, falling back to FileReader', error);
    }
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve({ image: img, dispose: () => {} });
      img.onerror = () => reject(new Error('Browser cannot decode this image format.'));
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.readAsDataURL(file);
  });
}

function sanitizeFilename(name) {
  return name.toLowerCase().replace(/[^a-z0-9-_]/g, '_');
}

function getJobDimensions(job) {
  if (job.baseWidth && job.baseHeight) {
    return { width: job.baseWidth, height: job.baseHeight };
  }
  const viewBox = job.svgElement?.viewBox?.baseVal;
  if (viewBox) {
    return { width: viewBox.width, height: viewBox.height };
  }
  return { width: 1024, height: 1024 };
}

async function rasterizeSvg(job, mimeType) {
  const { width, height } = getJobDimensions(job);
  const svgString = job.svgString;
  const blob = new Blob([svgString], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  const image = await loadSvgImage(url);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (mimeType === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(image, 0, 0, width, height);
  URL.revokeObjectURL(url);
  return new Promise((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error('Failed to rasterize SVG.'));
    }, mimeType, 0.92);
  });
}

function loadSvgImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

function generateEps(job) {
  const { width, height } = getJobDimensions(job);
  const lines = [
    '%!PS-Adobe-3.0 EPSF-3.0',
    `%%BoundingBox: 0 0 ${Math.round(width)} ${Math.round(height)}`,
    '1 -1 scale',
    `0 -${height.toFixed(3)} translate`,
  ];
  const paths = job.svgElement?.querySelectorAll('path') || [];
  paths.forEach((path) => {
    const fill = path.getAttribute('fill');
    if (!fill || fill === 'none') return;
    const rgb = colorToRgb(fill);
    if (!rgb) return;
    const points = collectPathPoints(path);
    if (points.length < 2) return;
    lines.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} setrgbcolor`);
    lines.push('newpath');
    points.forEach(([x, y], index) => {
      const px = x.toFixed(3);
      const py = (height - y).toFixed(3);
      lines.push(`${px} ${py} ${index === 0 ? 'moveto' : 'lineto'}`);
    });
    lines.push('closepath fill');
  });
  lines.push('showpage', '%%EOF');
  return lines.join('\n');
}

function generateDxf(job) {
  const { height } = getJobDimensions(job);
  const lines = ['0', 'SECTION', '2', 'ENTITIES'];
  const paths = job.svgElement?.querySelectorAll('path') || [];
  paths.forEach((path) => {
    const points = collectPathPoints(path);
    if (points.length < 2) return;
    lines.push('0', 'LWPOLYLINE', '8', '0', '90', String(points.length), '70', '1');
    points.forEach(([x, y]) => {
      lines.push('10', x.toFixed(3), '20', (height - y).toFixed(3));
    });
  });
  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n');
}

function colorToRgb(value) {
  if (!value || value === 'none') return null;
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.fillStyle = '#000000';
  try {
    ctx.fillStyle = value;
  } catch (error) {
    return null;
  }
  const computed = ctx.fillStyle;
  const match = computed.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!match) return null;
  return [match[1], match[2], match[3]].map((component) => (Number(component) / 255).toFixed(4));
}

function collectPathPoints(pathElement) {
  try {
    const length = pathElement.getTotalLength();
    if (!Number.isFinite(length) || length === 0) return [];
    const segments = Math.max(2, Math.min(1000, Math.ceil(length / 4)));
    const step = length / segments;
    const points = [];
    for (let i = 0; i <= segments; i++) {
      const point = pathElement.getPointAtLength(Math.min(length, i * step));
      points.push([point.x, point.y]);
    }
    return points;
  } catch (error) {
    console.error('Failed to sample path', error);
    return [];
  }
}

function scheduleAutoVectorize(job) {
  job.autoTuneDirty = true;
  if (job.status === 'processing') return;
  if (job.tuneTimer) {
    clearTimeout(job.tuneTimer);
  }
  job.tuneTimer = window.setTimeout(() => {
    job.tuneTimer = null;
    job.autoTuneDirty = false;
    vectorizeJob(job).finally(() => {
      if (job.autoTuneDirty && !job.tuneTimer) {
        scheduleAutoVectorize(job);
      }
    });
  }, 400);
}

function updateTuneOutput(field, value) {
  const control = field.closest('.tuner-control');
  if (!control) return;
  const output = control.querySelector('output[data-tune-output]');
  if (!output) return;
  output.textContent = formatTuneValue(field.dataset.tune, value ?? field.value);
}

function formatTuneValue(key, value) {
  if (key === 'engine') {
    if (value === 'potrace') return 'Potrace';
    return 'ImageTracer';
  }
  const num = Number(value);
  if (Number.isNaN(num)) return value;
  switch (key) {
    case 'colors':
      return `${Math.round(num)}`;
    case 'blur':
      return `${num.toFixed(1)} px`;
    case 'detail':
      return `${Math.round(num)} px`;
    case 'smoothing':
      return num.toFixed(2);
    case 'potraceThreshold':
      return `${Math.round(num)}`;
    case 'maxDimension':
      return `${Math.round(num)} px`;
    default:
      return `${num}`;
  }
}

function parseTuneValue(key, raw, element) {
  if (key === 'engine') return raw;
  const num = Number(raw);
  if (!Number.isNaN(num)) return num;
  if (element?.type === 'range') {
    return Number(element.min) || 0;
  }
  return 0;
}

function setJobZoom(job, value) {
  const clamped = Math.min(300, Math.max(50, Math.round(value || 100)));
  job.zoom = clamped;
  const slider = job.card.querySelector('[data-zoom-control]');
  if (slider) {
    slider.value = String(clamped);
  }
  const output = job.card.querySelector('output[data-zoom-output]');
  if (output) {
    output.textContent = `${clamped}%`;
  }
  applyZoom(job);
}

function applyZoom(job) {
  const host = job.card.querySelector('.svg-host');
  if (!host || !job.svgElement) return;
  const scale = (job.zoom || 100) / 100;
  const percent = `${(scale * 100).toFixed(2)}%`;
  host.style.width = percent;
  host.style.minWidth = percent;
  host.style.maxWidth = 'none';
  job.svgElement.style.width = '100%';
  job.svgElement.style.height = 'auto';
}

function removeJobFromQueue(job) {
  const before = state.queue.length;
  state.queue = state.queue.filter((item) => item !== job);
  if (state.queue.length !== before) {
    updateQueueInfo();
  }
}

function resetApp() {
  state.jobs.forEach((job) => {
    if (job.tuneTimer) {
      clearTimeout(job.tuneTimer);
      job.tuneTimer = null;
    }
  });
  state.queue = [];
  state.jobs.clear();
  jobsRoot.innerHTML = '';
  fileInput.value = '';
  updateQueueInfo();
}
