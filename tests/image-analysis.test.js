import test from "node:test";
import assert from "node:assert/strict";
import { extractTrace, SAMPLE_COUNT } from "../app/src/main/assets/image-analysis.js";

function makeImage(width, height, trace, traceColor = [220, 24, 55]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      data[offset] = 255; data[offset + 1] = 255; data[offset + 2] = 255; data[offset + 3] = 255;
    }
  }
  trace.forEach((y, x) => {
    for (let dy = -1; dy <= 1; dy += 1) {
      const offset = ((y + dy) * width + x) * 4;
      data[offset] = traceColor[0]; data[offset + 1] = traceColor[1]; data[offset + 2] = traceColor[2]; data[offset + 3] = 255;
    }
  });
  return { width, height, data };
}

test("extracts 96 calibrated samples from a contrasting image trace", () => {
  const width = 192, height = 100;
  const trace = Array.from({ length: width }, (_, x) => Math.round(50 - 20 * Math.sin(2 * Math.PI * x / width)));
  const result = extractTrace(makeImage(width, height, trace), { x0: 0, x1: width, yTop: 10, yBottom: 90 }, {
    xStartValue: 3, xEndValue: 7, yLowValue: -2, yHighValue: 2
  });
  assert.equal(result.samples.length, SAMPLE_COUNT);
  assert.equal(result.period, 4);
  assert.equal(result.usedColorTrace, true);
  assert.ok(Math.abs(result.samples[24] - 1) < 0.3);
  assert.ok(Math.abs(result.samples[72] + 1) < 0.3);
});

test("falls back to a dark line when no contrasting color is present", () => {
  const width = 192, height = 100;
  const trace = Array.from({ length: width }, (_, x) => Math.round(50 - 20 * Math.sin(2 * Math.PI * x / width)));
  const result = extractTrace(makeImage(width, height, trace, [15, 15, 15]),
    { x0: 0, x1: width, yTop: 10, yBottom: 90 },
    { xStartValue: 0, xEndValue: 1, yLowValue: 0, yHighValue: 1 });
  assert.equal(result.usedColorTrace, false);
  assert.ok(result.samples[24] > result.samples[72]);
});

test("rejects images without a detectable line", () => {
  const image = makeImage(100, 100, []);
  assert.throws(() => extractTrace(image, { x0: 10, x1: 90, yTop: 10, yBottom: 90 }, {
    xStartValue: 0, xEndValue: 1, yLowValue: 0, yHighValue: 1
  }), /No se detectó una curva/);
});
