'use strict';

(() => {
const email = document.getElementById('email');
const game = document.documentElement.dataset.game;
const viewport = window.visualViewport;
function sizeForKeyboard() {
  const typing = document.activeElement === email;
  if (typing && viewport && viewport.scale === 1 && viewport.height < innerHeight - 96) {
    document.documentElement.style.setProperty('--available-height', viewport.height + 'px');
  } else {
    document.documentElement.style.removeProperty('--available-height');
  }
}
viewport?.addEventListener('resize', sizeForKeyboard);
email.addEventListener('focus', sizeForKeyboard);
email.addEventListener('blur', sizeForKeyboard);

// The visible page and the iPhone display have different heights. Extend
// the scene under the glass while keeping the form in the visible center.
if (navigator.maxTouchPoints && CSS.supports('-webkit-touch-callout', 'none') &&
    matchMedia('(display-mode: browser)').matches) {
  const root = document.documentElement;
  const main = document.querySelector('main');
  function fitScreen() {
    if (viewport && Math.abs(viewport.scale - 1) > .01) return;
    const rotated = Math.abs(innerWidth - screen.height) < Math.abs(innerWidth - screen.width);
    const extra = (rotated ? screen.width : screen.height) - innerHeight;
    // Leave an oversized form scrollable, including with larger text.
    const cover = extra > 0 && extra < 260 && main.offsetHeight <= innerHeight + 1;
    if (!cover && !root.classList.contains('full-bleed')) return;
    // Allow for the different toolbar heights on notched and island phones.
    const above = cover ? Math.max(Math.ceil(extra * .4) + 4, extra - 94) : 0;
    const below = cover ? Math.ceil(extra * .6) + 16 : 0;
    root.style.setProperty('--above', above + 'px');
    root.style.setProperty('--below', below + 'px');
    root.classList.toggle('full-bleed', cover);
    if (document.activeElement !== email && scrollY !== above) scrollTo(0, above);
  }
  fitScreen();
  if (window.ResizeObserver) new ResizeObserver(fitScreen).observe(main);
  window.addEventListener('pageshow', fitScreen);
  window.addEventListener('resize', fitScreen);
  viewport?.addEventListener('resize', fitScreen);
  email.addEventListener('blur', () => requestAnimationFrame(fitScreen));
}

const street = document.querySelector('video');
const wide = matchMedia('(min-aspect-ratio: 6/5)');
const standard = matchMedia(game === 'ko' ? '(min-aspect-ratio: 7/10)' : '(min-aspect-ratio: 7/10), (min-width: 480px) and (min-aspect-ratio: 5/8)');
const format = 'video/mp4; codecs="avc1.640029"';
const loopSeconds = game === 'ko' ? 18 : 14;
function ready(format) {
  window.dispatchEvent(new CustomEvent('background-ready', {detail: {format, ready_ms: Math.round(performance.now())}}));
}
const Stream = [window.MediaSource, window.ManagedMediaSource]
  .find((type) => type?.isTypeSupported?.(format));
let active;

function clipFiles(layout) {
  const base = '/early-access/' + game + '/';
  const name = base + (game === 'ko' ? 'seoul-' : 'shibuya-') + layout;
  const version = street.dataset.mediaVersion ? '?v=' + street.dataset.mediaVersion : '';
  return {
    movie: name + '.mp4' + version,
    light: name + '-light.mp4' + version,
    animation: base + 'walk-' + layout + '.webp' + version
  };
}

// Safari can hold animated WebP on frame one until the complete file is in.
// Each of our frames is independent. Play short native image sequences during
// the first download, then let the browser loop the original image on its own.
async function streamAnimation(clip, image, signal) {
  const response = await fetch(clip.files.animation, { signal });
  if (!response.ok || !response.body) throw new Error('Image unavailable');
  const reader = response.body.getReader();
  const headerSize = 44; // RIFF, VP8X and ANIM from the WebP muxer
  let bytes = new Uint8Array(8), view = new DataView(bytes.buffer), received = 0;
  async function readTo(end) {
    while (received < end) {
      const { value, done } = await reader.read();
      if (done) throw new Error('Incomplete WebP');
      if (received < 8) {
        bytes.set(value.subarray(0, 8 - received), received);
        if (received + value.length < 8) {
          received += value.length;
          continue;
        }
        const size = view.getUint32(4, true) + 8;
        if (size < headerSize || size > 8 * 1024 * 1024) throw new Error('Unknown image size');
        const prefix = bytes;
        bytes = new Uint8Array(size);
        bytes.set(prefix);
        view = new DataView(bytes.buffer);
      }
      bytes.set(value, received);
      received += value.length;
    }
  }
  function display(parts) {
    if (signal.aborted) return;
    const url = URL.createObjectURL(new Blob(parts, { type: 'image/webp' }));
    image.onload = () => URL.revokeObjectURL(url);
    image.src = url;
  }
  await readTo(headerSize);
  if (view.getUint32(30) !== 0x414e494d)
    throw new Error('Unexpected animation header');
  const header = bytes.slice(0, headerSize);
  const riff = new DataView(header.buffer);
  riff.setUint16(42, 1, true); // Each temporary segment plays just once.
  let offset = headerSize, due = 0, elapsed = 0;
  async function atBoundary() {
    const wait = due - performance.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
  }
  while (!signal.aborted && offset < bytes.length) {
    const start = offset;
    let duration = 0;
    while (offset < bytes.length && duration < (start === headerSize ? 330 : 498)) {
      await readTo(offset + 24);
      if (view.getUint32(offset) !== 0x414e4d46) throw new Error('Missing animation frame');
      duration += view.getUint32(offset + 20, true) & 0xffffff;
      offset += 8 + view.getUint32(offset + 4, true);
    }
    await readTo(offset);
    if (start === headerSize && received === bytes.length) break;
    await atBoundary();
    riff.setUint32(4, headerSize + offset - start - 8, true);
    display([header, bytes.subarray(start, offset)]);
    clip.clock.start = performance.now() - elapsed;
    elapsed += duration;
    due = Math.max(performance.now(), due) + duration;
  }
  await atBoundary();
  display([bytes]);
  clip.clock.start = performance.now();
}

function removeBackup(clip) {
  clip.animation?.abort();
  clip.backup?.remove();
  clip.backup = null;
}

function animateInstead(clip) {
  if (clip !== active || document.hidden || clip.backup) return;
  const image = new Image();
  image.alt = '';
  image.addEventListener('load', () => ready('webp'), { once: true });
  image.onerror = () => {
    image.remove();
    if (clip.backup === image) clip.backup = null;
  };
  clip.backup = image;
  clip.clock.start = performance.now();
  street.after(image);
  if (window.ReadableStream && (window.ManagedMediaSource || CSS.supports('-webkit-touch-callout', 'none'))) {
    clip.animation = new AbortController();
    const { signal } = clip.animation;
    streamAnimation(clip, image, signal).catch(() => {
      if (!signal.aborted) image.src = clip.files.animation;
    });
  } else {
    image.src = clip.files.animation;
  }
}

function watchProgress(clip, delay) {
  clearTimeout(clip.timer);
  if (!document.hidden) clip.timer = setTimeout(() => animateInstead(clip), delay);
}

function playMovie(clip) {
  if (clip !== active || document.hidden || !clip.url) return;
  watchProgress(clip, 2400);
  street.muted = true;
  street.play().catch((error) => {
    if (clip !== active || error.name === 'AbortError') return;
    if (error.name === 'NotAllowedError') {
      // Avoid downloading two complete versions on a phone in Low Power Mode.
      clip.blocked = true;
      clip.controller.abort();
      animateInstead(clip);
    } else {
      clip.useFile();
    }
  });
}

function attach(clip, source) {
  if (clip.url) URL.revokeObjectURL(clip.url);
  clip.url = URL.createObjectURL(source);
  street.muted = true;
  street.src = clip.url;
  playMovie(clip);
}

// Estimate transfer speed using only bytes needed for the first frame.
// On fast links continue that very same request. On slow links switch before
// decoding, so there is never a visible restart or a change of camera.
async function openMovie(clip, light) {
  const signal = clip.controller.signal;
  clip.light = !!light;
  const response = await fetch(light ? clip.files.light : clip.files.movie, { signal });
  if (!response.ok) throw new Error('Video unavailable');
  if (!Stream || !response.body?.getReader) return { initial: [await response.blob()] };
  const reader = response.body.getReader();
  const initial = [];
  if (!light) {
    const minimum = { portrait: 340, standard: 470, wide: 620 }[clip.layout]; // bytes/ms
    const start = performance.now();
    let size = 0;
    while (size < minimum * 135) {
      const { value, done } = await reader.read();
      if (done) break;
      initial.push(value);
      size += value.byteLength;
      const elapsed = performance.now() - start;
      if (elapsed > 135 && size / elapsed < minimum) {
        reader.cancel().catch(() => {});
        return openMovie(clip, true);
      }
    }
  }
  return { reader, initial };
}

// Both hosts can stream fragments from a single request.
// Feed its fragments straight to the decoder as they arrive. Retain the bytes
// until endOfStream so unsupported decoders can use a normal seekable Blob.
async function startMovie(clip) {
  const parts = [];
  let media, buffer, next = 0, complete = false, file = false;
  clip.useFile = function () {
    if (clip !== active || clip.blocked) return;
    media = null;
    if (file) return animateInstead(clip);
    if (complete) {
      file = true;
      attach(clip, new Blob(parts, { type: 'video/mp4' }));
      parts.length = 0;
    }
  };
  function pump() {
    if (clip !== active || clip.blocked || !media || !buffer || buffer.updating) return;
    try {
      if (next < parts.length) {
        buffer.appendBuffer(parts[next++]);
      } else if (complete && media.readyState === 'open') {
        media.endOfStream();
        parts.length = 0;
        file = true;
      }
    } catch {
      clip.useFile();
    }
  }

  if (Stream && window.ReadableStream) {
    try {
      media = new Stream();
      media.addEventListener('sourceopen', () => {
        if (clip !== active || !media || clip.blocked) return;
        try {
          buffer = media.addSourceBuffer(format);
          buffer.addEventListener('updateend', pump);
          buffer.addEventListener('error', clip.useFile);
          pump();
        } catch { clip.useFile(); }
      }, { once: true });
      attach(clip, media);
    } catch { clip.useFile(); }
  }

  try {
    const { reader, initial } = await openMovie(clip, !media || navigator.connection?.saveData);
    if (clip !== active || clip.blocked) return;
    parts.push(...initial);
    if (reader) {
      pump();
      while (true) {
        const { value, done } = await reader.read();
        if (clip !== active || clip.blocked) return;
        if (done) break;
        parts.push(value);
        pump();
      }
    } else {
      media = null;
    }
    if (clip !== active || clip.blocked) return;
    complete = true;
    if (!media) clip.useFile();
    else if (buffer) pump();
    else setTimeout(() => { if (!buffer) clip.useFile(); }, 600);
  } catch {
    if (!clip.blocked) animateInstead(clip);
  }
}

// A "playing" event can fire while the first frame is still on screen.
street.addEventListener('timeupdate', () => {
  const clip = active;
  if (!clip?.url || street.paused || street.readyState < 2 ||
      street.currentTime === clip.lastTime || document.hidden) return;
  clip.lastTime = street.currentTime;
  if (clip.backup) {
    // Keep the game sequence in sync if a tap unlocks playback.
    // Keep the animation on top until the same moment is available in HD.
    if (clip.retry && !clip.aligned) {
      const at = ((performance.now() - clip.clock.start) / 1000) % loopSeconds;
      if (!street.buffered.length || street.buffered.end(street.buffered.length - 1) < Math.min(at + .25, loopSeconds - .01)) return;
      clip.aligned = true;
      if (Math.abs(street.currentTime - at) > .12) {
        street.currentTime = at;
        return;
      }
    }
    removeBackup(clip);
  }
  if (!clip.playing) { clip.playing = true; ready(clip.light ? 'light' : 'mp4'); }
  watchProgress(clip, 1800);
});
street.addEventListener('error', () => { if (active?.url) active.useFile(); });

function loadStreet(retry = false) {
  const layout = wide.matches ? 'wide' : standard.matches ? 'standard' : 'portrait';
  if (active?.layout === layout && retry !== true) return;
  const backup = retry === true ? active?.backup : null;
  if (active) {
    clearTimeout(active.timer);
    active.controller.abort();
    if (!backup) removeBackup(active);
    street.pause();
    if (active.url) URL.revokeObjectURL(active.url);
    street.removeAttribute('src');
    street.load();
  }
  const animation = backup ? active.animation : null;
  const clock = backup ? active.clock : {};
  active = { layout, files: clipFiles(layout), lastTime: 0, backup, animation, clock, retry, controller: new AbortController() };
  watchProgress(active, 2400);
  startMovie(active);
}

function onVisibility() {
  if (!active) return;
  if (document.hidden) {
    clearTimeout(active.timer);
    street.pause();
  } else if (active.blocked) {
    animateInstead(active);
  } else if (active.url) {
    playMovie(active);
  } else {
    watchProgress(active, 2400);
  }
}

let resizeTimer;
function chooseLayout() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(loadStreet, 100);
}
wide.addEventListener('change', chooseLayout);
standard.addEventListener('change', chooseLayout);
document.addEventListener('visibilitychange', onVisibility);
window.addEventListener('pageshow', (event) => { if (event.persisted) onVisibility(); });

// A normal tap can restore full-resolution video on restricted phones.
function resumeMovie() {
  if (active?.blocked) {
    if (!active.retry) loadStreet(true);
  }
  else if (active?.url && street.paused && !street.error) playMovie(active);
}
document.addEventListener('click', resumeMovie, { passive: true });
document.addEventListener('keydown', resumeMovie);
loadStreet();
})();
