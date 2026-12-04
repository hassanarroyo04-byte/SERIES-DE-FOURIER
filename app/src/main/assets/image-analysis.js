export const SAMPLE_COUNT = 96;

export function extractTrace(imageData, bounds, calibration) {
  const { width, height, data } = imageData;
  const left = Math.max(0, Math.min(width - 1, Math.round(bounds.x0)));
  const right = Math.max(left + 1, Math.min(width, Math.round(bounds.x1)));
  const top = Math.max(0, Math.min(height - 2, Math.round(bounds.yTop)));
  const bottom = Math.max(top + 1, Math.min(height - 1, Math.round(bounds.yBottom)));
  const values = [];
  const missing = [];
  const rawRows = [];
  let colorHits = 0;

  for (let sample = 0; sample < SAMPLE_COUNT; sample += 1) {
    const x = Math.round(left + (right - left - 1) * sample / (SAMPLE_COUNT - 1));
    let bestColor = null;
    let bestDark = null;
    for (let y = top; y <= bottom; y += 1) {
      let red = 0;
      let green = 0;
      let blue = 0;
      let count = 0;
      for (let dx = -1; dx <= 1; dx += 1) {
        const px = x + dx;
        if (px < left || px >= right) continue;
        const offset = (y * width + px) * 4;
        red += data[offset];
        green += data[offset + 1];
        blue += data[offset + 2];
        count += 1;
      }
      red /= count; green /= count; blue /= count;
      const maximum = Math.max(red, green, blue);
      const minimum = Math.min(red, green, blue);
      const saturation = maximum === 0 ? 0 : (maximum - minimum) / maximum;
      const luminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
      const colorScore = saturation * 0.8 + (1 - luminance) * 0.2;
      const darkScore = (1 - luminance) * 0.75 + saturation * 0.25;
      if (saturation > 0.24 && (!bestColor || colorScore > bestColor.score)) {
        bestColor = { y, score: colorScore };
      }
      if (luminance < 0.58 && (!bestDark || darkScore > bestDark.score)) {
        bestDark = { y, score: darkScore };
      }
    }
    const candidate = bestColor || bestDark;
    if (bestColor) colorHits += 1;
    if (candidate) {
      rawRows.push(candidate.y);
      values.push((bottom - candidate.y) / (bottom - top));
    } else {
      rawRows.push(null);
      values.push(null);
      missing.push(sample);
    }
  }

  if (missing.length > SAMPLE_COUNT * 0.35) {
    throw new Error("No se detectó una curva suficiente. Intenta con mayor contraste y menos cuadrícula.");
  }
  for (let i = 0; i < values.length; i += 1) {
    if (values[i] !== null) continue;
    let before = i - 1;
    let after = i + 1;
    while (before >= 0 && values[before] === null) before -= 1;
    while (after < values.length && values[after] === null) after += 1;
    if (before >= 0 && after < values.length) {
      values[i] = values[before] + (values[after] - values[before]) * (i - before) / (after - before);
    } else if (before >= 0) {
      values[i] = values[before];
    } else if (after < values.length) {
      values[i] = values[after];
    } else {
      throw new Error("No se encontró una curva en la zona seleccionada.");
    }
  }

  const rows = rawRows.map((row, i) => row === null ? (1 - values[i]) * (bottom - top) + top : row);
  const smoothedRows = rows.map((row, i) => {
    const nearby = rows.slice(Math.max(0, i - 2), Math.min(rows.length, i + 3)).sort((a, b) => a - b);
    return nearby[Math.floor(nearby.length / 2)];
  });
  const smoothed = smoothedRows.map((row) => (bottom - row) / (bottom - top));
  const usedColorTrace = colorHits >= SAMPLE_COUNT * 0.18;
  const samples = smoothed.map((value) =>
    calibration.yLowValue + value * (calibration.yHighValue - calibration.yLowValue));
  const period = calibration.xEndValue - calibration.xStartValue;

  return { samples, normalized: smoothed, period, colorHits, usedColorTrace, missingCount: missing.length };
}
