export function parseSamples(text) {
  const tokens = text.trim().split(/[\s,;]+/).filter(Boolean);
  if (tokens.length < 3) throw new Error("Ingresa al menos tres muestras.");
  const values = tokens.map((token) => {
    const value = Number(token);
    if (!Number.isFinite(value)) throw new Error(`"${token}" no es un número válido.`);
    return value;
  });
  return values;
}

export function computeFourier(samples, period, harmonics, origin = 0) {
  if (!Array.isArray(samples) || samples.some((value) => !Number.isFinite(value))) {
    throw new Error("Las muestras deben ser números finitos.");
  }
  if (!(period > 0) || !Number.isFinite(period)) throw new Error("El periodo debe ser mayor que cero.");
  if (!Number.isFinite(origin)) throw new Error("El origen debe ser un número válido.");
  if (!Number.isInteger(harmonics) || harmonics < 1 || harmonics > 40) {
    throw new Error("El número de armónicos debe estar entre 1 y 40.");
  }
  if (samples.length < 2 * harmonics + 1) {
    throw new Error(`Para ${harmonics} armónicos se necesitan al menos ${2 * harmonics + 1} muestras.`);
  }
  const count = samples.length;
  const mean = samples.reduce((sum, value) => sum + value, 0) / count;
  const coefficients = [];
  for (let n = 1; n <= harmonics; n += 1) {
    let cosineSum = 0;
    let sineSum = 0;
    for (let j = 0; j < count; j += 1) {
      const angle = 2 * Math.PI * n * j / count;
      cosineSum += samples[j] * Math.cos(angle);
      sineSum += samples[j] * Math.sin(angle);
    }
    coefficients.push({ n, a: 2 * cosineSum / count, b: 2 * sineSum / count });
  }
  return { mean, a0: 2 * mean, period, origin, harmonics, sampleCount: count, coefficients };
}

export function validateSegments(segments, period) {
  if (!Number.isFinite(period) || period <= 0) {
    throw new Error("El periodo T debe ser un número mayor que cero.");
  }
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new Error("Agrega al menos un tramo para definir la señal.");
  }

  const tolerance = Math.max(1e-9, period * 1e-9);
  const checked = segments.map((segment, index) => {
    const start = Number(segment.start);
    const end = Number(segment.end);
    const valueStart = Number(segment.valueStart);
    const valueEnd = segment.type === "linear" ? Number(segment.valueEnd) : valueStart;
    if (![start, end, valueStart, valueEnd].every(Number.isFinite)) {
      throw new Error(`El tramo ${index + 1} contiene un valor vacío o no numérico.`);
    }
    if (segment.type !== "constant" && segment.type !== "linear") {
      throw new Error(`Selecciona si el tramo ${index + 1} es constante o lineal.`);
    }
    if (end <= start) {
      throw new Error(`En el tramo ${index + 1}, el final debe ser mayor que el inicio.`);
    }
    return { start, end, valueStart, valueEnd, type: segment.type };
  });

  if (Math.abs(checked[0].start) > tolerance) {
    throw new Error("La señal debe comenzar en t = 0. Ajusta el inicio del primer tramo.");
  }
  checked[0].start = 0;
  for (let index = 1; index < checked.length; index += 1) {
    const difference = checked[index].start - checked[index - 1].end;
    if (Math.abs(difference) > tolerance) {
      throw new Error(difference > 0
        ? `Hay un hueco entre los tramos ${index} y ${index + 1}. Sus límites deben coincidir.`
        : `Los tramos ${index} y ${index + 1} se traslapan. Sus límites deben coincidir.`);
    }
    checked[index].start = checked[index - 1].end;
  }
  if (Math.abs(checked[checked.length - 1].end - period) > tolerance) {
    throw new Error(`Los tramos deben terminar exactamente en T = ${formatNumber(period)}.`);
  }
  checked[checked.length - 1].end = period;
  return checked;
}

function integrateSegment(segment, omega) {
  const { start, end, valueStart, valueEnd, type } = segment;
  const duration = end - start;
  const endValue = type === "constant" ? valueStart : valueEnd;
  const slope = type === "linear" ? (endValue - valueStart) / duration : 0;
  const alpha = omega * start;
  const beta = omega * end;
  const cosineIntegral = valueStart * (Math.sin(beta) - Math.sin(alpha)) / omega
    + slope * (duration * Math.sin(beta) / omega
      + (Math.cos(beta) - Math.cos(alpha)) / (omega * omega));
  const sineIntegral = valueStart * (Math.cos(alpha) - Math.cos(beta)) / omega
    + slope * (-duration * Math.cos(beta) / omega
      + (Math.sin(beta) - Math.sin(alpha)) / (omega * omega));
  return { cosineIntegral, sineIntegral, slope };
}

export function computePiecewiseFourier(segments, period, harmonics) {
  if (!Number.isInteger(harmonics) || harmonics < 1 || harmonics > 40) {
    throw new Error("El número de armónicos debe estar entre 1 y 40.");
  }
  const checked = validateSegments(segments, period);
  const areas = checked.map((segment) => {
    const duration = segment.end - segment.start;
    const endValue = segment.type === "constant" ? segment.valueStart : segment.valueEnd;
    const area = segment.type === "constant"
      ? segment.valueStart * duration
      : (segment.valueStart + endValue) * duration / 2;
    return { ...segment, duration, endValue, area };
  });
  const mean = areas.reduce((sum, segment) => sum + segment.area, 0) / period;
  const coefficients = [];
  for (let n = 1; n <= harmonics; n += 1) {
    const omega = 2 * Math.PI * n / period;
    const contributions = areas.map((segment) => ({
      ...integrateSegment(segment, omega),
      start: segment.start,
      end: segment.end,
      valueStart: segment.valueStart,
      valueEnd: segment.endValue,
      type: segment.type
    }));
    coefficients.push({
      n,
      a: 2 / period * contributions.reduce((sum, item) => sum + item.cosineIntegral, 0),
      b: 2 / period * contributions.reduce((sum, item) => sum + item.sineIntegral, 0),
      omega,
      contributions
    });
  }
  return {
    mean,
    a0: 2 * mean,
    period,
    origin: 0,
    harmonics,
    sampleCount: null,
    segmentCount: checked.length,
    areas,
    coefficients
  };
}

export function evaluateFourier(result, phase) {
  return result.mean + result.coefficients.reduce((sum, item) => {
    const angle = 2 * Math.PI * item.n * phase;
    return sum + item.a * Math.cos(angle) + item.b * Math.sin(angle);
  }, 0);
}

export function formatNumber(value) {
  if (Math.abs(value) < 1e-10) return "0";
  return Number(value.toPrecision(6)).toString();
}
