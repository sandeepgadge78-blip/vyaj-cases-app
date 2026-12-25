// OCR image preprocessing helper (grayscale + adaptive contrast boost for PDF/photo scans)
export async function processPixels(data: Uint8ClampedArray): Promise<Uint8ClampedArray> {
  const out = new Uint8ClampedArray(data.length);
  let sum = 0;
  const count = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    sum += (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  }
  const avg = count > 0 ? sum / count : 180;
  const thresh = Math.max(115, Math.min(205, avg * 0.88));

  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    const v = lum < thresh ? Math.max(0, Math.round(lum * 0.55)) : Math.min(255, Math.round(lum + (255 - lum) * 0.72));
    out[i] = v;
    out[i + 1] = v;
    out[i + 2] = v;
    out[i + 3] = 255;
  }
  return out;
}
