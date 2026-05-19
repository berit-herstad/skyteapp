"use strict";

const state = {
  img: null,
  imgData: null,
  displayScale: 1,
  centerPx: null,
  centerDiameterPx: null,
  shots: [],
  manualEdit: false,
};

const $ = (id) => document.getElementById(id);

function setHint(text, level) {
  const el = $("hint");
  el.textContent = text;
  el.className = "hint" + (level ? " " + level : "");
}

function loadFromFile(file) {
  const reader = new FileReader();
  reader.onload = (e) => loadImage(e.target.result);
  reader.readAsDataURL(file);
}

function loadImage(src) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    state.img = img;
    state.shots = [];
    state.centerPx = null;
    state.centerDiameterPx = null;
    state.manualEdit = false;
    if (!prepareImageData()) return;
    draw();
    analyze();
  };
  img.onerror = () => {
    setHint("Kunne ikke laste bilde. Bruk «Last opp» og velg filen manuelt.", "error");
  };
  img.src = src;
}

function prepareImageData() {
  const img = state.img;
  const maxDim = 1200;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);

  const tmp = document.createElement("canvas");
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext("2d");
  ctx.drawImage(img, 0, 0, w, h);
  try {
    state.imgData = ctx.getImageData(0, 0, w, h);
    state.workSize = { w, h };
    return true;
  } catch (e) {
    setHint("CORS-feil ved lesing av bildet. Last opp filen direkte med «Last opp».", "error");
    state.imgData = null;
    return false;
  }
}

function draw() {
  const canvas = $("canvas");
  const ctx = canvas.getContext("2d");
  if (!state.img) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  const maxW = Math.min(window.innerWidth - 60, 560);
  const ws = state.workSize;
  const scale = maxW / ws.w;
  canvas.width = Math.round(ws.w * scale);
  canvas.height = Math.round(ws.h * scale);
  state.displayScale = scale;

  const tmp = document.createElement("canvas");
  tmp.width = ws.w;
  tmp.height = ws.h;
  tmp.getContext("2d").putImageData(state.imgData, 0, 0);
  ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height);

  drawOverlay(ctx, scale);
}

function drawOverlay(ctx, s) {
  if (state.centerPx) {
    const c = state.centerPx;
    ctx.strokeStyle = "#3aa6ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(c.x * s - 14, c.y * s);
    ctx.lineTo(c.x * s + 14, c.y * s);
    ctx.moveTo(c.x * s, c.y * s - 14);
    ctx.lineTo(c.x * s, c.y * s + 14);
    ctx.stroke();
  }

  ctx.strokeStyle = "#ff5151";
  ctx.fillStyle = "#ff5151";
  ctx.lineWidth = 2;
  for (let i = 0; i < state.shots.length; i++) {
    const sh = state.shots[i];
    ctx.beginPath();
    ctx.arc(sh.x * s, sh.y * s, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = "bold 12px sans-serif";
    ctx.fillText((i + 1).toString(), sh.x * s + 14, sh.y * s + 4);
  }

  if (state.shots.length > 0 && state.centerPx) {
    const m = computeMPI();
    ctx.strokeStyle = "#4ade80";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(m.x * s, m.y * s, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(state.centerPx.x * s, state.centerPx.y * s);
    ctx.lineTo(m.x * s, m.y * s);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function detectCenter() {
  const d = state.imgData.data;
  const w = state.imgData.width;
  const h = state.imgData.height;

  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = (d[i] + d[i + 1] + d[i + 2]) / 3;
      if (v < 70) mask[y * w + x] = 1;
    }
  }

  const visited = new Uint8Array(w * h);
  let largest = null;
  let largestSize = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!mask[idx] || visited[idx]) continue;

      const stack = [idx];
      visited[idx] = 1;
      let count = 0;
      let sx = 0, sy = 0;
      let minX = x, maxX = x, minY = y, maxY = y;

      while (stack.length) {
        const cidx = stack.pop();
        const cx = cidx % w;
        const cy = (cidx - cx) / w;
        count++;
        sx += cx; sy += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (cx > 0) {
          const n = cidx - 1;
          if (mask[n] && !visited[n]) { visited[n] = 1; stack.push(n); }
        }
        if (cx < w - 1) {
          const n = cidx + 1;
          if (mask[n] && !visited[n]) { visited[n] = 1; stack.push(n); }
        }
        if (cy > 0) {
          const n = cidx - w;
          if (mask[n] && !visited[n]) { visited[n] = 1; stack.push(n); }
        }
        if (cy < h - 1) {
          const n = cidx + w;
          if (mask[n] && !visited[n]) { visited[n] = 1; stack.push(n); }
        }
      }

      const bbW = maxX - minX;
      const bbH = maxY - minY;
      const aspect = Math.min(bbW, bbH) / Math.max(bbW, bbH);
      if (count > largestSize && aspect > 0.5 && bbW > 10 && bbH > 10) {
        largestSize = count;
        largest = { cx: sx / count, cy: sy / count, bbW, bbH };
      }
    }
  }

  if (!largest) return false;
  state.centerPx = { x: largest.cx, y: largest.cy };
  state.centerDiameterPx = Math.max(largest.bbW, largest.bbH);
  return true;
}

function detectShots() {
  const d = state.imgData.data;
  const w = state.imgData.width;
  const h = state.imgData.height;

  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const v = (r + g + b) / 3;
      const sat = maxC - minC;
      if (v > 95 && v < 195 && sat < 55) mask[y * w + x] = 1;
    }
  }

  const visited = new Uint8Array(w * h);
  const comps = [];
  const minSize = Math.max(20, (w * h) / 8000);
  const maxSize = (w * h) / 30;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!mask[idx] || visited[idx]) continue;
      const stack = [idx];
      visited[idx] = 1;
      let count = 0;
      let sx = 0, sy = 0;
      let minX = x, maxX = x, minY = y, maxY = y;

      while (stack.length) {
        const cidx = stack.pop();
        const cx = cidx % w;
        const cy = (cidx - cx) / w;
        count++;
        sx += cx; sy += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (cx > 0) {
          const n = cidx - 1;
          if (mask[n] && !visited[n]) { visited[n] = 1; stack.push(n); }
        }
        if (cx < w - 1) {
          const n = cidx + 1;
          if (mask[n] && !visited[n]) { visited[n] = 1; stack.push(n); }
        }
        if (cy > 0) {
          const n = cidx - w;
          if (mask[n] && !visited[n]) { visited[n] = 1; stack.push(n); }
        }
        if (cy < h - 1) {
          const n = cidx + w;
          if (mask[n] && !visited[n]) { visited[n] = 1; stack.push(n); }
        }
      }

      if (count < minSize || count > maxSize) continue;
      const bbW = Math.max(1, maxX - minX);
      const bbH = Math.max(1, maxY - minY);
      const aspect = Math.min(bbW, bbH) / Math.max(bbW, bbH);
      const fill = count / (bbW * bbH);
      if (aspect < 0.4 || fill < 0.35) continue;
      comps.push({ x: sx / count, y: sy / count, size: count });
    }
  }

  comps.sort((a, b) => b.size - a.size);
  state.shots = comps.slice(0, 5).map((c) => ({ x: c.x, y: c.y }));
}

function computeMPI() {
  let sx = 0, sy = 0;
  for (const s of state.shots) { sx += s.x; sy += s.y; }
  return { x: sx / state.shots.length, y: sy / state.shots.length };
}

function groupSizePx() {
  let max = 0;
  for (let i = 0; i < state.shots.length; i++) {
    for (let j = i + 1; j < state.shots.length; j++) {
      const dx = state.shots[i].x - state.shots[j].x;
      const dy = state.shots[i].y - state.shots[j].y;
      const dist = Math.hypot(dx, dy);
      if (dist > max) max = dist;
    }
  }
  return max;
}

function analyze() {
  if (!state.imgData) return;
  const okCenter = detectCenter();
  if (!state.manualEdit) detectShots();

  if (!okCenter) {
    setHint("Fant ikke skivesenter. Sjekk bildekvalitet.", "warn");
    $("result-section").hidden = true;
    draw();
    return;
  }
  if (state.shots.length === 0) {
    setHint("Fant ingen treff automatisk. Tap på skiven for å markere treff manuelt.", "warn");
    $("result-section").hidden = true;
    draw();
    return;
  }

  const centerMm = parseFloat($("center-mm").value) || 45;
  const clickMm = parseFloat($("click-mm").value) || 3.6;
  const distanceM = parseFloat($("distance-m").value) || 50;

  const mmPerPx = centerMm / state.centerDiameterPx;
  const clickMmAtDist = clickMm * (distanceM / 50);

  const m = computeMPI();
  const dxPx = m.x - state.centerPx.x;
  const dyPx = m.y - state.centerPx.y;
  const dxMm = dxPx * mmPerPx;
  const dyMm = dyPx * mmPerPx;

  const clickV = dyMm / clickMmAtDist;
  const clickH = dxMm / clickMmAtDist;

  renderResult({
    clickV,
    clickH,
    dxMm,
    dyMm,
    groupMm: groupSizePx() * mmPerPx,
    detected: state.shots.length,
  });

  setHint("Tap på skiven for å legge til/fjerne treff manuelt.");
  draw();
}

function renderResult({ clickV, clickH, dxMm, dyMm, groupMm, detected }) {
  const v = Math.round(clickV);
  const hCl = Math.round(clickH);

  const vAbs = Math.abs(v);
  const hAbs = Math.abs(hCl);

  const vArrow = v > 0 ? "↑" : v < 0 ? "↓" : "•";
  const vLabel = v > 0 ? "opp" : v < 0 ? "ned" : "midt";

  const hArrow = hCl > 0 ? "←" : hCl < 0 ? "→" : "•";
  const hLabel = hCl > 0 ? "venstre" : hCl < 0 ? "høyre" : "midt";

  $("rec-row").innerHTML = `
    <div class="rec-item">
      <div class="rec-arrow ${vAbs === 0 ? "zero" : ""}">${vArrow}</div>
      <div class="rec-num">${vAbs}</div>
      <div class="rec-label">klikk ${vLabel}</div>
    </div>
    <div class="rec-item">
      <div class="rec-arrow ${hAbs === 0 ? "zero" : ""}">${hArrow}</div>
      <div class="rec-num">${hAbs}</div>
      <div class="rec-label">klikk ${hLabel}</div>
    </div>
  `;

  const vDir = dyMm > 0 ? "under" : "over";
  const hDir = dxMm > 0 ? "høyre for" : "venstre for";

  $("stats").innerHTML = `
    Treffpunkt: <strong>${Math.abs(dyMm).toFixed(1)} mm ${vDir}</strong> og
    <strong>${Math.abs(dxMm).toFixed(1)} mm ${hDir}</strong> senter<br>
    Gruppestørrelse (største spredning): <strong>${groupMm.toFixed(1)} mm</strong><br>
    Treff oppdaget: <strong>${detected}</strong>
  `;

  $("result-section").hidden = false;
}

$("canvas").addEventListener("click", (e) => {
  if (!state.img) return;
  const rect = e.target.getBoundingClientRect();
  const x = (e.clientX - rect.left) / state.displayScale;
  const y = (e.clientY - rect.top) / state.displayScale;
  const threshold = 18 / state.displayScale;
  const hit = state.shots.findIndex((s) => Math.hypot(s.x - x, s.y - y) < threshold);
  if (hit >= 0) {
    state.shots.splice(hit, 1);
  } else if (state.shots.length < 5) {
    state.shots.push({ x, y });
  } else {
    setHint("Maks 5 treff. Fjern et eksisterende treff først (tap på det).", "warn");
    return;
  }
  state.manualEdit = true;
  analyze();
});

$("btn-upload").addEventListener("click", () => $("file-input").click());
$("btn-camera").addEventListener("click", () => $("camera-input").click());
$("file-input").addEventListener("change", (e) => {
  if (e.target.files[0]) loadFromFile(e.target.files[0]);
});
$("camera-input").addEventListener("change", (e) => {
  if (e.target.files[0]) loadFromFile(e.target.files[0]);
});
$("btn-example").addEventListener("click", () => loadImage("Skive.png"));
$("btn-reanalyze").addEventListener("click", () => {
  state.manualEdit = false;
  analyze();
});
$("btn-clear-shots").addEventListener("click", () => {
  state.shots = [];
  state.manualEdit = true;
  $("result-section").hidden = true;
  draw();
  setHint("Tap på skiven for å markere treff.");
});

for (const id of ["center-mm", "click-mm", "distance-m"]) {
  $(id).addEventListener("change", () => {
    if (state.img && state.shots.length) analyze();
  });
}

window.addEventListener("load", () => {
  const test = new Image();
  test.onload = () => loadImage("Skive.png");
  test.onerror = () => setHint("Trykk «Last opp» for å velge et bilde, eller «Eksempel» når serveren er startet.");
  test.src = "Skive.png";
});
