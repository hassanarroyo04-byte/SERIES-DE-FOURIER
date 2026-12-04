import test from "node:test";
import assert from "node:assert/strict";
import {
  computeFourier,
  computePiecewiseFourier,
  evaluateFourier,
  parseSamples,
  validateSegments
} from "../app/src/main/assets/math.js";

test("recovers sine Fourier coefficients from evenly spaced samples", () => {
  const count = 96;
  const samples = Array.from({ length: count }, (_, i) => 2 + 3 * Math.sin(2 * Math.PI * i / count));
  const result = computeFourier(samples, 4, 3, 2);

  assert.ok(Math.abs(result.mean - 2) < 1e-12);
  assert.ok(Math.abs(result.coefficients[0].a) < 1e-12);
  assert.ok(Math.abs(result.coefficients[0].b - 3) < 1e-12);
  assert.ok(Math.abs(evaluateFourier(result, 0.25) - 5) < 1e-12);
  assert.equal(result.origin, 2);
});

test("validates sample count, period and harmonics", () => {
  assert.throws(() => parseSamples("1, nope, 3"), /no es un número/);
  assert.throws(() => computeFourier([1, 2, 3], 0, 1), /periodo/);
  assert.throws(() => computeFourier([1, 2, 3], 1, 2), /al menos 5 muestras/);
  assert.throws(() => computeFourier([1, 2, 3], 1, 41), /entre 1 y 40/);
});

test("computes exact Fourier coefficients for a piecewise constant square wave", () => {
  const result = computePiecewiseFourier([
    { start: 0, end: 1, valueStart: 1, type: "constant" },
    { start: 1, end: 2, valueStart: -1, type: "constant" }
  ], 2, 40);

  assert.ok(Math.abs(result.mean) < 1e-12);
  assert.equal(result.coefficients.length, 40);
  assert.ok(Math.abs(result.coefficients[0].b - 4 / Math.PI) < 1e-12);
  assert.ok(Math.abs(result.coefficients[1].b) < 1e-12);
  assert.ok(Math.abs(result.coefficients[2].b - 4 / (3 * Math.PI)) < 1e-12);
  assert.ok(Math.abs(result.coefficients[0].a) < 1e-12);
});

test("computes exact coefficients for a linear ramp and validates continuous coverage", () => {
  const result = computePiecewiseFourier([
    { start: 0, end: 2, valueStart: 0, valueEnd: 2, type: "linear" }
  ], 2, 4);

  assert.equal(result.mean, 1);
  assert.ok(Math.abs(result.coefficients[0].a) < 1e-12);
  assert.ok(Math.abs(result.coefficients[0].b + 2 / Math.PI) < 1e-12);
  assert.ok(Math.abs(result.coefficients[1].b + 1 / Math.PI) < 1e-12);
  assert.throws(() => validateSegments([
    { start: 0, end: 0.9, valueStart: 1, type: "constant" },
    { start: 1, end: 2, valueStart: -1, type: "constant" }
  ], 2), /hueco/);
  assert.throws(() => validateSegments([
    { start: 0, end: 1.1, valueStart: 1, type: "constant" },
    { start: 1, end: 2, valueStart: -1, type: "constant" }
  ], 2), /traslapan/);
});

test("computes a 40-harmonic piecewise signal without discrete-sample limits", () => {
  const result = computePiecewiseFourier([
    { start: 0, end: 1, valueStart: 1, type: "constant" },
    { start: 1, end: 2, valueStart: -1, type: "constant" }
  ], 2, 40);
  assert.equal(result.coefficients[39].n, 40);
});

test("calculates a constant signal with no harmonic components", () => {
  const result = computeFourier(Array(16).fill(4), 2, 3);
  assert.equal(result.mean, 4);
  for (const coefficient of result.coefficients) {
    assert.ok(Math.abs(coefficient.a) < 1e-12);
    assert.ok(Math.abs(coefficient.b) < 1e-12);
  }
});
