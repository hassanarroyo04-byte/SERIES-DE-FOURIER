import { computeFourier, computePiecewiseFourier, evaluateFourier, formatNumber } from "./math.js";
import { clearHistory, deleteCalculation, getHistory, saveCalculation } from "./storage.js";
import { extractTrace } from "./image-analysis.js";

const $ = (id) => document.getElementById(id);
const tabs = document.querySelectorAll(".tab");
const panels = document.querySelectorAll(".panel");
const resultSection = $("resultSection");
let photo = null;
const photoCanvas = $("photoCanvas");
const photoContext = photoCanvas.getContext("2d", { willReadFrequently: true });
const sourceCanvas = document.createElement("canvas");
const sourceContext = sourceCanvas.getContext("2d", { willReadFrequently: true });
let markers = { xStart: 0.1, xEnd: 0.9, yLow: 0.9, yHigh: 0.1 };
let toastTimer;
let manualSegments = [
  { start: 0, end: 1, valueStart: 1, valueEnd: 1, type: "constant" },
  { start: 1, end: 2, valueStart: -1, valueEnd: -1, type: "constant" }
];
let previousPeriod = 2;

renderSegmentRows();

tabs.forEach((tab) => tab.addEventListener("click", () => {
  tabs.forEach((item) => item.classList.toggle("active", item === tab));
  panels.forEach((panel) => panel.classList.toggle("hidden", panel.id !== tab.dataset.panel));
  resultSection.classList.add("hidden");
  if (tab.dataset.panel === "historyPanel") renderHistory().catch(showError);
}));

$("manualPeriod").addEventListener("input", () => {
  const period = Number($("manualPeriod").value);
  if (!Number.isFinite(period) || period <= 0 || !manualSegments.length) return;
  const last = manualSegments[manualSegments.length - 1];
  if (Math.abs(last.end - previousPeriod) < Math.max(1e-9, previousPeriod * 1e-9)) {
    last.end = period;
    renderSegmentRows();
  }
  previousPeriod = period;
});

$("segmentRows").addEventListener("input", (event) => {
  const input = event.target.closest("[data-segment-field]");
  if (!input) return;
  const index = Number(input.dataset.segmentIndex);
  const field = input.dataset.segmentField;
  if (manualSegments[index]) {
    manualSegments[index][field] = field === "type"
      ? input.value
      : input.value.trim() === "" ? Number.NaN : Number(input.value);
  }
});

$("segmentRows").addEventListener("change", (event) => {
  const input = event.target.closest("[data-segment-field]");
  if (!input || input.dataset.segmentField !== "type") return;
  const index = Number(input.dataset.segmentIndex);
  if (manualSegments[index]) {
    manualSegments[index].type = input.value;
    renderSegmentRows();
  }
});

$("segmentRows").addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-segment]");
  if (!button) return;
  manualSegments.splice(Number(button.dataset.removeSegment), 1);
  renderSegmentRows();
});

$("addSegment").addEventListener("click", () => {
  if (!manualSegments.length) {
    const period = Number($("manualPeriod").value);
    if (!(period > 0)) return showToast("Escribe primero un periodo mayor que cero.");
    manualSegments.push({ start: 0, end: period, valueStart: 0, valueEnd: 0, type: "constant" });
    renderSegmentRows();
    return;
  }
  const lastIndex = manualSegments.length - 1;
  const last = manualSegments[lastIndex];
  const midpoint = (last.start + last.end) / 2;
  if (midpoint <= last.start || midpoint >= last.end) {
    showToast("El último tramo es demasiado pequeño para dividirlo.");
    return;
  }
  const valueMidpoint = last.type === "linear"
    ? last.valueStart + (last.valueEnd - last.valueStart) / 2
    : last.valueStart;
  manualSegments[lastIndex] = { ...last, end: midpoint, valueEnd: valueMidpoint };
  manualSegments.push({
    start: midpoint,
    end: last.end,
    valueStart: valueMidpoint,
    valueEnd: last.valueEnd,
    type: last.type
  });
  renderSegmentRows();
});

$("manualCalculate").addEventListener("click", () => {
  try {
    const period = Number($("manualPeriod").value);
    const harmonics = Number($("manualHarmonics").value);
    const segments = manualSegments.map((segment) => ({ ...segment }));
    const result = computePiecewiseFourier(segments, period, harmonics);
    const samples = samplePiecewiseSignal(result.areas, 96);
    const unit = $("periodUnit").value.trim() || "unid.";
    persistAndRender(result, samples, "Entrada manual", null, {
      description: `${segments.length} tramos · T = ${formatNumber(period)} ${unit} · ${harmonics} armónicos`,
      steps: [
        `Se analizó un periodo completo, desde t = 0 hasta t = ${formatNumber(period)} ${unit}, dividido en ${segments.length} tramos.`
      ],
      manualGuide: true,
      unit
    });
  } catch (error) {
    showError(error);
  }
});

$("photoInput").addEventListener("change", async (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  try {
    await loadPhoto(file);
    $("photoWorkspace").classList.remove("hidden");
    updateCalibrationStatus();
    showToast("Imagen cargada y reducida para análisis local.");
  } catch (error) {
    showError(error);
  } finally {
    if (window.LocalMedia) window.LocalMedia.deletePendingCameraFile();
    event.target.value = "";
  }
});

$("photoCanvas").addEventListener("click", (event) => {
  if (!photo) return;
  const rect = photoCanvas.getBoundingClientRect();
  const target = $("calibrationTarget").value;
  const isX = target === "xStart" || target === "xEnd";
  const ratio = isX ? (event.clientX - rect.left) / rect.width : (event.clientY - rect.top) / rect.height;
  markers[target] = Math.max(0.1, Math.min(0.9, ratio));
  drawPhoto();
  updateCalibrationStatus();
});

$("photoCalculate").addEventListener("click", () => {
  try {
    if (!photo) throw new Error("Primero captura o selecciona una foto.");
    if (markers.xStart >= markers.xEnd) throw new Error("El punto x₀ debe estar a la izquierda de x₁.");
    if (markers.yHigh >= markers.yLow) throw new Error("La referencia vertical superior debe estar arriba de la inferior.");
    const harmonics = Number($("photoHarmonics").value);
    const xStartValue = Number($("xStartValue").value);
    const xEndValue = Number($("xEndValue").value);
    const yLowValue = Number($("yLowValue").value);
    const yHighValue = Number($("yHighValue").value);
    if (![xStartValue, xEndValue, yLowValue, yHighValue].every(Number.isFinite)) {
      throw new Error("Completa todos los valores de calibración con números válidos.");
    }
    const x0 = markers.xStart * photo.width;
    const x1 = markers.xEnd * photo.width;
    const yTop = markers.yHigh * photo.height;
    const yBottom = markers.yLow * photo.height;
    const imageData = sourceContext.getImageData(0, 0, photo.width, photo.height);
    const trace = extractTrace(imageData, { x0, x1, yTop, yBottom }, {
      xStartValue, xEndValue, yLowValue, yHighValue
    });
    const period = xEndValue - xStartValue;
    const result = computeFourier(trace.samples, period, harmonics, xStartValue);
    const method = trace.usedColorTrace ? "trazo de color" : "línea oscura";
    persistAndRender(result, trace.samples, "Análisis de fotografía", photo.dataUrl, {
      description: `96 muestras · T = ${formatNumber(period)} · ${method}`,
      steps: [
        "Se redujo la foto a un máximo de 640 px y se analizaron los píxeles en el dispositivo.",
        `Se trazaron 96 muestras con detección de ${method}; se interpolaron ${trace.missingCount} puntos faltantes y se suavizaron variaciones pequeñas.`,
        `Calibración: x₀ = ${formatNumber(xStartValue)}, x₁ = ${formatNumber(xEndValue)}, y inferior = ${formatNumber(yLowValue)}, y superior = ${formatNumber(yHighValue)}.`
      ]
    });
  } catch (error) {
    showError(error);
  }
});

$("clearHistory").addEventListener("click", async () => {
  try {
    await clearHistory();
    await renderHistory();
    showToast("Historial local borrado.");
  } catch (error) {
    showError(error);
  }
});

async function loadPhoto(file) {
  const dataUrl = await readAsDataUrl(file);
  const image = await decodeImage(dataUrl);
  const scale = Math.min(1, 640 / Math.max(image.naturalWidth, image.naturalHeight));
  sourceCanvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  sourceCanvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  sourceContext.drawImage(image, 0, 0, sourceCanvas.width, sourceCanvas.height);
  const compressed = sourceCanvas.toDataURL("image/jpeg", 0.76);
  photo = { width: sourceCanvas.width, height: sourceCanvas.height, dataUrl: compressed };
  photoCanvas.width = photo.width;
  photoCanvas.height = photo.height;
  markers = { xStart: 0.1, xEnd: 0.9, yLow: 0.9, yHigh: 0.1 };
  drawPhoto();
}

function drawPhoto() {
  if (!photo) return;
  const image = new Image();
  image.onload = () => {
    photoCanvas.width = photo.width;
    photoCanvas.height = photo.height;
    photoContext.drawImage(image, 0, 0);
    const coordinates = [
      ["xStart", markers.xStart * photo.width, true],
      ["xEnd", markers.xEnd * photo.width, true],
      ["yLow", markers.yLow * photo.height, false],
      ["yHigh", markers.yHigh * photo.height, false]
    ];
    photoContext.save();
    photoContext.lineWidth = Math.max(2, photo.width / 280);
    photoContext.setLineDash([8, 6]);
    coordinates.forEach(([key, position, vertical]) => {
      photoContext.strokeStyle = key.startsWith("x") ? "#355be8" : "#e83e67";
      photoContext.beginPath();
      if (vertical) {
        photoContext.moveTo(position, 0);
        photoContext.lineTo(position, photo.height);
      } else {
        photoContext.moveTo(0, position);
        photoContext.lineTo(photo.width, position);
      }
      photoContext.stroke();
    });
    photoContext.restore();
  };
  image.src = photo.dataUrl;
}

function updateCalibrationStatus() {
  const ready = markers.xStart < markers.xEnd && markers.yHigh < markers.yLow;
  $("calibrationStatus").textContent = ready
    ? "Azul: límites de un periodo. Rosa: referencias de y. Toca cada punto para ajustarlo; el valor se edita en los campos."
    : "Ajusta los puntos: x₀ a la izquierda de x₁ y la referencia superior por encima de la inferior.";
}

async function persistAndRender(result, samples, source, imageData, metadata) {
  try {
    const record = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: Date.now(),
      source,
      imageData,
      samples,
      result,
      description: metadata.description,
      steps: metadata.steps,
      manualGuide: metadata.manualGuide || false,
      unit: metadata.unit || ""
    };
    await saveCalculation(record);
    renderResult(record);
    showToast("Cálculo guardado solo en este dispositivo.");
  } catch (error) {
    showError(error);
  }
}

function renderResult(record) {
  const { result, samples, source, steps } = record;
  const content = $("resultContent");
  content.replaceChildren();
  const coefficientLines = result.coefficients.map(({ n, a, b }) =>
    `<div class="coefficient"><strong>n = ${n}</strong><span>a<sub>${n}</sub> = ${formatNumber(a)} &nbsp; b<sub>${n}</sub> = ${formatNumber(b)}</span></div>`).join("");
  const stepList = record.manualGuide ? null : [
    `Se tomaron ${result.sampleCount} valores equidistantes en un periodo T = ${formatNumber(result.period)}.`,
    ...steps,
    `Valor medio: a₀/2 = (1/${result.sampleCount}) Σ f(tⱼ) = ${formatNumber(result.mean)}.`,
    ...result.coefficients.map(({ n, a, b }) =>
      `Armónico ${n}: a${n} = (2/${result.sampleCount}) Σ f(tⱼ) cos(2π·${n}·j/${result.sampleCount}) = ${formatNumber(a)}; b${n} = (2/${result.sampleCount}) Σ f(tⱼ) sin(2π·${n}·j/${result.sampleCount}) = ${formatNumber(b)}.`),
    "Se sustituyeron el valor medio y los coeficientes en la suma de Fourier truncada."
  ];
  const guide = record.manualGuide
    ? renderManualGuide(record)
    : `<article class="card result-card"><h3>Pasos del cálculo</h3><ol class="steps">${stepList.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol></article>`;
  content.innerHTML = `
    <article class="card result-card">
      <h3>Resultado · ${escapeHtml(source)}</h3>
      <p class="result-summary">${escapeHtml(record.description)}</p>
      <div class="formula">f(t) ≈ ${formatNumber(result.mean)} + Σ<sub>n=1</sub><sup>${result.harmonics}</sup> [a<sub>n</sub> cos(2πn(t − ${formatNumber(result.origin)})/${formatNumber(result.period)}) + b<sub>n</sub> sin(2πn(t − ${formatNumber(result.origin)})/${formatNumber(result.period)})]</div>
      <h3 style="margin-top:18px">Coeficientes calculados</h3>
      <div class="coefficient"><strong>a₀/2</strong><span>${formatNumber(result.mean)} (a₀ = ${formatNumber(result.a0)})</span></div>
      ${coefficientLines}
      <h3 style="margin-top:18px">Señal y aproximación</h3>
      ${plotSvg(samples, result)}
    </article>
    ${guide}`;
  resultSection.classList.remove("hidden");
  resultSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderSegmentRows() {
  const rows = $("segmentRows");
  if (!rows) return;
  rows.innerHTML = manualSegments.map((segment, index) => {
    const finalValue = segment.type === "constant" ? segment.valueStart : segment.valueEnd;
    return `<div class="segment-grid segment-row">
      <input type="number" step="any" value="${escapeHtml(fieldValue(segment.start))}" data-segment-index="${index}" data-segment-field="start" aria-label="Inicio del tramo ${index + 1}">
      <input type="number" step="any" value="${escapeHtml(fieldValue(segment.end))}" data-segment-index="${index}" data-segment-field="end" aria-label="Fin del tramo ${index + 1}">
      <input type="number" step="any" value="${escapeHtml(fieldValue(segment.valueStart))}" data-segment-index="${index}" data-segment-field="valueStart" aria-label="Valor inicial del tramo ${index + 1}">
      <input type="number" step="any" value="${escapeHtml(fieldValue(finalValue))}" data-segment-index="${index}" data-segment-field="valueEnd" aria-label="Valor final del tramo ${index + 1}" ${segment.type === "constant" ? "disabled" : ""}>
      <select class="segment-type" data-segment-index="${index}" data-segment-field="type" aria-label="Tipo del tramo ${index + 1}">
        <option value="constant" ${segment.type === "constant" ? "selected" : ""}>Constante</option>
        <option value="linear" ${segment.type === "linear" ? "selected" : ""}>Lineal</option>
      </select>
      <button class="remove-segment" type="button" data-remove-segment="${index}" aria-label="Eliminar tramo ${index + 1}">×</button>
    </div>`;
  }).join("");
}

function fieldValue(value) {
  return Number.isFinite(value) ? String(value) : "";
}

function samplePiecewiseSignal(segments, count) {
  return Array.from({ length: count }, (_, index) => {
    const time = index / count * segments[segments.length - 1].end;
    const segment = segments.find((item) => time < item.end) || segments[segments.length - 1];
    if (segment.type === "constant") return segment.valueStart;
    const fraction = (time - segment.start) / segment.duration;
    return segment.valueStart + fraction * (segment.endValue - segment.valueStart);
  });
}

function renderManualGuide(record) {
  const { result, unit, steps } = record;
  const yUnit = "unidades de señal";
  const areaRows = result.areas.map((segment, index) => {
    const areaCalculation = segment.type === "constant"
      ? `${formatNumber(segment.valueStart)} × ${formatNumber(segment.duration)}`
      : `((${formatNumber(segment.valueStart)} + ${formatNumber(segment.endValue)}) / 2) × ${formatNumber(segment.duration)}`;
    const explanation = segment.type === "constant"
      ? `Rectángulo: el valor ${formatNumber(segment.valueStart)} se mantiene durante ${formatNumber(segment.duration)} ${unit}.`
      : `Trapecio: el valor cambia linealmente de ${formatNumber(segment.valueStart)} a ${formatNumber(segment.endValue)} en ${formatNumber(segment.duration)} ${unit}.`;
    return `<li><strong>Tramo ${index + 1}, de ${formatNumber(segment.start)} a ${formatNumber(segment.end)} ${escapeHtml(unit)}:</strong> ${explanation} Área = ${areaCalculation} = ${formatNumber(segment.area)}.</li>`;
  }).join("");
  const coefficientDetails = result.coefficients.map((coefficient) => {
    const contributionRows = coefficient.contributions.map((item, index) => {
      const label = item.type === "constant" ? "constante" : "lineal";
      const alpha = formatNumber(coefficient.omega * item.start);
      const beta = formatNumber(coefficient.omega * item.end);
      return `<div class="guide-note"><strong>Tramo ${index + 1} (${label}), [${formatNumber(item.start)}, ${formatNumber(item.end)}]:</strong>
        <br>La pendiente es m = (valor final − valor inicial) / duración = (${formatNumber(item.valueEnd)} − ${formatNumber(item.valueStart)}) / ${formatNumber(item.end - item.start)} = ${formatNumber(item.slope)}.
        <br>En este tramo, f(t) = v<sub>0</sub> + m(t − inicio), donde m es la pendiente en unidades de señal por ${escapeHtml(unit)}.
        <br>Con α = ${alpha}, β = ${beta}, ω = ${formatNumber(coefficient.omega)} y duración d = ${formatNumber(item.end - item.start)}, las fórmulas del tramo son:
        <br>I<sub>cos</sub> = v<sub>0</sub>(sin β − sin α)/ω + m[d sin β/ω + (cos β − cos α)/ω²] = ${formatNumber(item.cosineIntegral)}.
        <br>I<sub>sin</sub> = v<sub>0</sub>(cos α − cos β)/ω + m[−d cos β/ω + (sin β − sin α)/ω²] = ${formatNumber(item.sineIntegral)}.
        <br>Por tanto, el aporte a a<sub>${coefficient.n}</sub> es (2/T) I<sub>cos</sub> = ${formatNumber(2 / result.period * item.cosineIntegral)} y el aporte a b<sub>${coefficient.n}</sub> es (2/T) I<sub>sin</sub> = ${formatNumber(2 / result.period * item.sineIntegral)}.
        <br><span class="muted-math">En las integrales se usa α = ω<sub>${coefficient.n}</sub>·inicio = ${alpha} y β = ω<sub>${coefficient.n}</sub>·fin = ${beta}. La fórmula ya considera si el tramo es constante o lineal.</span>
      </div>`;
    }).join("");
    return `<details class="coefficient-detail"><summary>Armónico ${coefficient.n}: a<sub>${coefficient.n}</sub> = ${formatNumber(coefficient.a)}; b<sub>${coefficient.n}</sub> = ${formatNumber(coefficient.b)}</summary>
      <p>Frecuencia angular ω<sub>${coefficient.n}</sub> = 2π(${coefficient.n})/T = ${formatNumber(coefficient.omega)} rad/${escapeHtml(unit)}. Se integra cada tramo y se suman sus aportes.</p>
      ${contributionRows}
      <p><strong>Suma de aportes:</strong> a<sub>${coefficient.n}</sub> = ${formatNumber(coefficient.a)} y b<sub>${coefficient.n}</sub> = ${formatNumber(coefficient.b)}.</p>
    </details>`;
  }).join("");
  return `<article class="card result-card">
    <h3>Guía paso a paso: ¿de dónde sale el resultado?</h3>
    <p class="guide-intro">La serie de Fourier representa una señal periódica como la suma de un valor promedio y ondas seno y coseno. En este cálculo se integra exactamente cada tramo constante o lineal; no se aproxima con una lista de puntos.</p>
    <ol class="steps">
      <li><strong>Fijar un periodo.</strong> La señal se describe entre t = 0 y T = ${formatNumber(result.period)} ${escapeHtml(unit)}. Al terminar el periodo, se repite desde el principio. Por eso las uniones entre periodos pueden tener saltos.</li>
      <li><strong>Calcular el área y el valor promedio.</strong> Un tramo constante forma un rectángulo; uno lineal forma un trapecio:
        <ul>${areaRows}</ul>
        Se suman las áreas: ${result.areas.map((segment) => formatNumber(segment.area)).join(" + ")} = ${formatNumber(result.areas.reduce((sum, segment) => sum + segment.area, 0))}. Se divide entre el periodo: a₀/2 = promedio = área total/T = ${formatNumber(result.mean)} ${escapeHtml(yUnit)}. Por tanto, a₀ = 2 × promedio = ${formatNumber(result.a0)}.
      </li>
      <li><strong>Entender los armónicos.</strong> El armónico n completa n oscilaciones dentro de un periodo. Su frecuencia angular es ω<sub>n</sub> = 2πn/T. Por ejemplo, el primero da una oscilación y el armónico ${result.harmonics} da ${result.harmonics} oscilaciones por periodo.</li>
      <li><strong>Comparar la señal con cada onda.</strong> a<sub>n</sub> mide cuánto coincide la señal con un coseno y b<sub>n</sub> cuánto coincide con un seno:
        <div class="guide-note">a<sub>n</sub> = (2/T) ∫₀ᵀ f(t) cos(2πnt/T) dt<br>b<sub>n</sub> = (2/T) ∫₀ᵀ f(t) sin(2πnt/T) dt<br>Como f(t) cambia de expresión en cada tramo, la integral se separa: se calcula en cada tramo y después se suman los resultados.</div>
      </li>
      <li><strong>Revisar el desarrollo de cada armónico.</strong> Toca un armónico para ver su frecuencia, la pendiente de cada tramo, las integrales seno/coseno y cuánto aporta cada tramo a sus coeficientes.</li>
      <li><strong>Formar la aproximación.</strong> Se suma el promedio más los ${result.harmonics} armónicos calculados. Cuantos más armónicos se incluyen, más detalles de la forma de onda pueden representarse.</li>
    </ol>
    <div class="guide-note"><strong>Importante:</strong> estos coeficientes describen el periodo que ingresaste y la repetición periódica de ese periodo. Los saltos en la señal se aproximan con ondulaciones cerca del salto; aumentar armónicos no elimina ese efecto.</div>
    <h4 class="guide-subtitle">Desarrollo de coeficientes</h4>
    ${coefficientDetails}
  </article>`;
}

function plotSvg(samples, result) {
  const width = 640, height = 220, pad = 28;
  const allValues = samples.concat(Array.from({ length: 240 }, (_, i) => evaluateFourier(result, i / 240)));
  let min = Math.min(...allValues), max = Math.max(...allValues);
  if (max === min) { min -= 1; max += 1; }
  const margin = (max - min) * 0.12;
  min -= margin; max += margin;
  const x = (phase) => pad + phase * (width - 2 * pad);
  const y = (value) => height - pad - (value - min) / (max - min) * (height - 2 * pad);
  const original = samples.map((value, i) => `${i === 0 ? "M" : "L"}${x(i / samples.length).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
  const approximation = Array.from({ length: 241 }, (_, i) => `${i === 0 ? "M" : "L"}${x(i / 240).toFixed(1)},${y(evaluateFourier(result, i / 240)).toFixed(1)}`).join(" ");
  return `<svg class="plot" viewBox="0 0 ${width} ${height}" role="img" aria-label="Señal original y aproximación de Fourier"><path d="M${pad},${pad}V${height - pad}H${width - pad}" fill="none" stroke="#dce2ed"/><path d="${original}" fill="none" stroke="#9aa7bd" stroke-width="2" stroke-dasharray="5 5"/><path d="${approximation}" fill="none" stroke="#315eea" stroke-width="3"/><text x="${pad}" y="18" font-size="11" fill="#66738d">Original · · ·</text><text x="${pad + 102}" y="18" font-size="11" fill="#315eea">Fourier —</text></svg>`;
}

async function renderHistory() {
  const records = await getHistory();
  const list = $("historyList");
  list.replaceChildren();
  $("clearHistory").classList.toggle("hidden", records.length === 0);
  if (!records.length) {
    list.innerHTML = '<p class="empty-history">Aún no hay cálculos guardados en este dispositivo.</p>';
    return;
  }
  records.forEach((record) => {
    const item = document.createElement("div");
    item.className = "history-item";
    if (record.imageData) {
      const image = document.createElement("img");
      image.className = "history-thumb";
      image.src = record.imageData;
      image.alt = "Foto local del cálculo";
      item.append(image);
    }
    const meta = document.createElement("div");
    meta.className = "history-meta";
    const date = new Date(record.createdAt).toLocaleString();
    meta.innerHTML = `<strong>${escapeHtml(record.source)}</strong><span>${escapeHtml(record.description)} · ${escapeHtml(date)}</span>`;
    const view = document.createElement("button");
    view.type = "button";
    view.textContent = "Ver";
    view.addEventListener("click", () => renderResult(record));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", "Eliminar cálculo");
    remove.addEventListener("click", async () => {
      try { await deleteCalculation(record.id); await renderHistory(); }
      catch (error) { showError(error); }
    });
    item.append(meta, view, remove);
    list.append(item);
  });
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("No se pudo leer la imagen seleccionada."));
    reader.readAsDataURL(file);
  });
}

function decodeImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("No se pudo abrir la imagen."));
    image.src = source;
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function showError(error) {
  showToast(error instanceof Error ? error.message : String(error));
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
}
