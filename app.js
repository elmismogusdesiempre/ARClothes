import { drawLive, loadDetector, origins, updateAnchors } from './tracking.js';

const colors = {
  vino: ['Vino', '#702f3d'],
  crudo: ['Crudo', '#b4a688'],
  carbon: ['Carbón', '#383739'],
  piedra: ['Piedra', '#9a8d78'],
  tiza: ['Tiza', '#c3b79a'],
  grafito: ['Grafito', '#575155'],
};
const catalog = {
  tops: { name: 'Camiseta esencial', options: ['vino', 'crudo'], files: ['camiseta'] },
  pants: { name: 'Pantalón recto', options: ['carbon', 'piedra'], files: ['pantalon'] },
  shoes: { name: 'Tenis urbanos', options: ['tiza', 'grafito'], files: ['tenis-izq', 'tenis-der'] },
};

const defaults = { tops: 'vino', pants: 'carbon', shoes: 'tiza' };
let selection = { ...defaults };
let category = 'tops';
const byId = (id) => document.getElementById(id);
const tabs = [...document.querySelectorAll('[role="tab"]')];
const panel = byId('garments');
const selectionStatus = byId('selection-status');
const stage = byId('stage');
const demo = byId('demo');
const video = byId('camera');
const overlay = byId('overlay');
const mode = byId('mode').querySelector('span');
const hint = byId('stage-hint');
const cameraButton = byId('camera-toggle');
const cameraLabel = cameraButton.querySelector('span');
const cameraError = byId('camera-error');
const fullScreen = byId('fullscreen');
const guide = byId('guide');

const demoContext = demo.getContext('2d');
const liveContext = overlay.getContext('2d');
const capture = document.createElement('canvas');
const captureContext = capture.getContext('2d', { willReadFrequently: true });
const anchors = new Map();
let detector;
let stream;
let starting = false;
let generation = 0;
let animationId;
let lastFrame = -Infinity;
let lastVideoTime = null;

function photo(src) {
  const item = new Image();
  item.decoding = 'async';
  item.onload = drawDemo;
  item.src = 'assets/' + src + '.webp';
  return item;
}

const base = photo('fitting-base');
const textures = Object.fromEntries(
  Object.values(catalog).flatMap(({ options, files }) =>
    options.map((option) => [option, files.map((file) => photo(file + '-' + option))])),
);

function icon(name) {
  return '<svg aria-hidden="true"><use href="#i-' + name + '"/></svg>';
}

function renderCatalog() {
  for (const tab of tabs) {
    const active = tab.dataset.category === category;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  }
  panel.setAttribute('aria-labelledby', 'tab-' + category);
  const { name, options } = catalog[category];
  panel.replaceChildren(...options.map((option) => {
    const [label, color] = colors[option];
    const card = document.createElement('button');
    card.className = 'button garment';
    card.type = 'button';
    card.dataset.option = option;
    card.setAttribute('aria-pressed', String(selection[category] === option));
    card.innerHTML = `
      <span class="garment-visual">
        <img src="assets/card-${option}.webp" alt="" width="220" height="190">
        <span class="picked">${icon('check')}</span>
      </span>
      <span class="garment-details">
        <strong>${name}</strong>
        <small><i class="swatch" style="--swatch:${color}"></i>${label}</small>
      </span>`;
    return card;
  }));
}

function updateSelection(message) {
  for (const [key, option] of Object.entries(selection)) {
    byId('look-' + key).textContent = colors[option][0];
  }
  for (const card of panel.querySelectorAll('.garment')) {
    card.setAttribute('aria-pressed', String(selection[category] === card.dataset.option));
  }
  selectionStatus.textContent = message;
  drawDemo();
  if (stage.dataset.mode === 'live') paintLive();
}

function selectedTextures() {
  return { tops: textures[selection.tops], pants: textures[selection.pants], shoes: textures[selection.shoes] };
}

function drawDemo() {
  const { tops, pants, shoes } = selectedTextures();
  const layers = [
    [base, [167, 150]],
    [shoes[0], origins.shoeLeft],
    [shoes[1], origins.shoeRight],
    [pants[0], origins.pants],
    [tops[0], origins.tops],
  ];
  demoContext.clearRect(0, 0, demo.width, demo.height);
  for (const [item, [x, y]] of layers) {
    if (item.naturalWidth) demoContext.drawImage(item, x - 167, y - 150);
  }
}

function activateCategory(next) {
  if (next === category) return;
  category = next;
  renderCatalog();
}

for (const button of document.querySelectorAll('[data-category]')) {
  button.addEventListener('click', () => activateCategory(button.dataset.category));
}
for (const [index, tab] of tabs.entries()) {
  tab.addEventListener('keydown', (event) => {
    const nextIndex = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (nextIndex === undefined) return;
    event.preventDefault();
    activateCategory(tabs[nextIndex].dataset.category);
    tabs[nextIndex].focus();
  });
}

panel.addEventListener('click', (event) => {
  const card = event.target.closest('[data-option]');
  if (!card) return;
  selection[category] = card.dataset.option;
  updateSelection(catalog[category].name + ' en ' + colors[card.dataset.option][0] + '.');
});
byId('reset').addEventListener('click', () => {
  selection = { ...defaults };
  updateSelection('Conjunto restablecido.');
});

function paintLive() {
  const count = drawLive(liveContext, anchors, selectedTextures());
  const label = count === 3 ? 'Conjunto ajustado' : count > 0
    ? count + ' de 3 prendas ajustadas · Muestra los otros marcadores'
    : 'Buscando marcadores · Ubícate de frente';
  if (hint.textContent !== label) hint.textContent = label;
}

function tick(time) {
  if (!stream) return;
  animationId = requestAnimationFrame(tick);
  if (video.readyState < 2 || time - lastFrame < 32 || video.currentTime === lastVideoTime) return;
  lastFrame = time;
  lastVideoTime = video.currentTime;

  const scale = Math.min(960 / video.videoWidth, 660 / video.videoHeight, 1);
  const width = Math.round(video.videoWidth * scale);
  const height = Math.round(video.videoHeight * scale);
  if (capture.width !== width || capture.height !== height) {
    overlay.width = capture.width = width;
    overlay.height = capture.height = height;
    anchors.clear();
  }

  captureContext.drawImage(video, 0, 0, width, height);
  updateAnchors(detector, captureContext.getImageData(0, 0, width, height), anchors, time);
  paintLive();
}

function showError(message) {
  cameraError.textContent = message;
  cameraError.hidden = false;
}

function setLive(live) {
  stage.dataset.mode = live ? 'live' : 'demo';
  video.hidden = overlay.hidden = hint.hidden = !live;
  demo.hidden = live;
  mode.textContent = live ? 'Cámara en vivo' : 'Modo demo';
  cameraLabel.textContent = live ? 'Apagar cámara' : 'Activar cámara';
}

function stopCamera() {
  generation++;
  cancelAnimationFrame(animationId);
  const previous = stream;
  stream = undefined;
  previous?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
  anchors.clear();
  liveContext.clearRect(0, 0, overlay.width, overlay.height);
  hint.textContent = '';
  lastFrame = -Infinity;
  lastVideoTime = null;
  starting = false;
  cameraButton.disabled = false;
  setLive(false);
}

function cameraFailure(error) {
  if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
    return 'El navegador bloqueó la cámara. Permite su uso y vuelve a activarla.';
  }
  if (error.name === 'NotFoundError') return 'Conecta una cámara para usar el modo en vivo.';
  if (error.name === 'NotReadableError') return 'La cámara está ocupada o no está disponible. Cierra otras apps que la usen y vuelve a intentar.';
  return error.message === 'No se pudo cargar el seguimiento.'
    ? 'No se pudo cargar el seguimiento. Recarga la página y vuelve a intentar.'
    : 'No se pudo iniciar la cámara. Revisa tu dispositivo e inténtalo otra vez.';
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    showError('Abre el probador desde HTTPS o localhost en un navegador compatible con cámara.');
    return;
  }
  starting = true;
  const session = ++generation;
  cameraError.hidden = true;
  cameraButton.disabled = true;
  cameraLabel.textContent = 'Iniciando cámara…';

  try {
    // Start in the click gesture on mobile. Loading the detector never sends video out.
    const requesting = navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: { ideal: 'user' } },
    }).then((requested) => {
      if (session === generation) stream = requested;
      else requested.getTracks().forEach((track) => track.stop());
      return requested;
    });
    [detector] = await Promise.all([loadDetector(), requesting]);
    if (session !== generation) return;
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (session !== generation) return;
      stopCamera();
      showError('Se desconectó la cámara. Puedes activarla de nuevo.');
    }, { once: true });
    video.srcObject = stream;
    video.hidden = false;
    await video.play();
    if (session !== generation) return;
    setLive(true);
    hint.textContent = 'Buscando marcadores · Ubícate de frente';
    animationId = requestAnimationFrame(tick);
  } catch (error) {
    if (session !== generation) return;
    stopCamera();
    showError(cameraFailure(error));
  } finally {
    if (session === generation) {
      starting = false;
      cameraButton.disabled = false;
    }
  }
}

cameraButton.addEventListener('click', () => {
  if (starting) return;
  if (stream) stopCamera();
  else startCamera();
});
window.addEventListener('pagehide', stopCamera);

function syncFullscreen() {
  const active = document.fullscreenElement === stage || stage.classList.contains('expanded');
  const label = active ? 'Salir de pantalla completa' : 'Pantalla completa';
  fullScreen.setAttribute('aria-label', label);
  fullScreen.title = label;
  document.body.style.overflow = stage.classList.contains('expanded') ? 'hidden' : '';
}
fullScreen.addEventListener('click', async () => {
  if (document.fullscreenElement === stage) await document.exitFullscreen();
  else if (stage.classList.contains('expanded')) stage.classList.remove('expanded');
  else if (stage.requestFullscreen) {
    try {
      await stage.requestFullscreen();
    } catch {
      stage.classList.add('expanded');
    }
  } else stage.classList.add('expanded');
  syncFullscreen();
});
document.addEventListener('fullscreenchange', syncFullscreen);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && stage.classList.contains('expanded')) {
    stage.classList.remove('expanded');
    syncFullscreen();
    fullScreen.focus();
  }
});

for (const trigger of [byId('help'), byId('setup')]) {
  trigger.addEventListener('click', () => guide.showModal());
}
guide.addEventListener('click', (event) => {
  if (event.target !== guide) return;
  const box = guide.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) guide.close();
});

renderCatalog();
drawDemo();
