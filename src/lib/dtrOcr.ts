import { createWorker } from 'tesseract.js';

export interface OcrProgressUpdate {
  fileIndex: number;
  totalFiles: number;
  fileName: string;
  status: string;
  progress: number; // 0 to 100
}

export interface OcrExtractionResult {
  combinedText: string;
  matchedLines: string[];
  rawTexts: string[];
}

const DATE_TIME_LINE_REGEX =
  /(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}|\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2})\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)/i;

/**
 * Normalizes common OCR noise from NIA Biometrics Portal table screenshots
 * into clean tab/space-separated attendance lines consumable by parseNiaBiometricsText.
 */
export function normalizeOcrBiometricText(rawText: string): {
  cleanedText: string;
  matchedLines: string[];
} {
  if (!rawText) return { cleanedText: '', matchedLines: [] };

  const lines = rawText
    .split(/\r?\n/)
    .map((rawLine) => {
      let line = rawLine
        .replace(/[|¦[\]{}]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (!line) return '';

      // Normalize common OCR letter/digit swaps inside dates & times
      line = line
        // Fix uppercase O/o inside digit pairs (e.g. 2O26, O8:28, 12/O5/2026)
        .replace(/(?<=\d)[Oo](?=\d)/g, '0')
        .replace(/\b[Oo](?=\d[:;.]\d{2})/g, '0')
        .replace(/(?<=\d[\/\-])[Oo](?=\d)/g, '0')
        // Fix semicolons/commas inside time tokens (08;28;17 -> 08:28:17)
        .replace(/(\b\d{1,2})[;,.](\d{2})([:;,.](\d{2}))?\s*(AM|PM|am|pm)\b/g, (_, h, m, _secGroup, s, ap) =>
          s ? `${h}:${m}:${s} ${ap.toUpperCase()}` : `${h}:${m} ${ap.toUpperCase()}`
        )
        // Ensure space before AM/PM
        .replace(/(\d)(AM|PM)\b/gi, '$1 $2')
        // Fix Bio1 / Bio2 / Web OCR misreads
        .replace(/\bB[i1l]o\s*[1lI|]\b/gi, 'Bio1')
        .replace(/\bB[i1l]o\s*[2Zz]\b/gi, 'Bio2')
        .replace(/\bW[e3]b\b/gi, 'Web');

      return line;
    })
    .filter(Boolean);

  const matchedLines = lines.filter((line) => DATE_TIME_LINE_REGEX.test(line));
  return {
    cleanedText: (matchedLines.length > 0 ? matchedLines : lines).join('\n'),
    matchedLines,
  };
}

/**
 * Upscales & contrast-enhances screenshot images in memory before OCR so
 * small table fonts on attendance.region11.nia.gov.ph are read accurately.
 */
async function preprocessImageForOcr(file: File): Promise<HTMLCanvasElement | File> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode screenshot image'));
      el.src = objectUrl;
    });

    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    if (!naturalW || !naturalH) return file;

    // Upscale 2x (bounded so high-DPI screenshots stay fast)
    const maxDim = 2600;
    const desiredScale = Math.min(2.2, maxDim / Math.max(naturalW, naturalH));
    const scale = Math.max(1, desiredScale);

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(naturalW * scale);
    canvas.height = Math.round(naturalH * scale);

    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if ('filter' in ctx) {
      ctx.filter = 'grayscale(100%) contrast(1.35)';
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    return canvas;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Runs client-side OCR (Tesseract.js) on 1 or more biometric portal screenshots.
 * Works 100% inside the browser with no backend or paid API key required.
 */
export async function extractBiometricTextFromImages(
  files: File[],
  onProgress?: (update: OcrProgressUpdate) => void
): Promise<OcrExtractionResult> {
  if (files.length === 0) {
    return { combinedText: '', matchedLines: [], rawTexts: [] };
  }

  let currentFileIndex = 0;
  let currentFileName = files[0].name;

  const worker = await createWorker('eng', 1, {
    logger: (msg) => {
      if (!onProgress) return;
      const pct = typeof msg.progress === 'number' ? Math.round(msg.progress * 100) : 0;
      const overallPct = Math.min(
        99,
        Math.round(((currentFileIndex + (msg.status === 'recognizing text' ? msg.progress : 0.15)) / files.length) * 100)
      );
      onProgress({
        fileIndex: currentFileIndex,
        totalFiles: files.length,
        fileName: currentFileName,
        status: msg.status || 'Analyzing screenshot...',
        progress: Math.max(pct > 0 ? overallPct : 5, 5),
      });
    },
  });

  try {
    await worker.setParameters({
      preserve_interword_spaces: '1',
    });

    const rawTexts: string[] = [];
    const allMatchedLines: string[] = [];
    const allCleanedBlocks: string[] = [];

    for (let i = 0; i < files.length; i++) {
      currentFileIndex = i;
      currentFileName = files[i].name;

      onProgress?.({
        fileIndex: i,
        totalFiles: files.length,
        fileName: files[i].name,
        status: 'Enhancing image clarity...',
        progress: Math.round((i / files.length) * 100),
      });

      const preparedInput = await preprocessImageForOcr(files[i]);
      const result = await worker.recognize(preparedInput);
      const rawText = result?.data?.text || '';
      rawTexts.push(rawText);

      const { cleanedText, matchedLines } = normalizeOcrBiometricText(rawText);
      if (matchedLines.length > 0) {
        allMatchedLines.push(...matchedLines);
      }
      if (cleanedText) {
        allCleanedBlocks.push(cleanedText);
      }
    }

    onProgress?.({
      fileIndex: files.length - 1,
      totalFiles: files.length,
      fileName: files[files.length - 1].name,
      status: 'Complete',
      progress: 100,
    });

    const finalLines =
      allMatchedLines.length > 0
        ? Array.from(new Set(allMatchedLines))
        : allCleanedBlocks;

    return {
      combinedText: finalLines.join('\n'),
      matchedLines: Array.from(new Set(allMatchedLines)),
      rawTexts,
    };
  } finally {
    await worker.terminate();
  }
}
