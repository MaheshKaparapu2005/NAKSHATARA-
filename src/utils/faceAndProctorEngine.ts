/**
 * Hybrid Real-Time Face Tracking, Gaze Estimation, Liveness & Camera Integrity Engine.
 *
 * Uses the native browser `FaceDetector` API when available (Chrome/Edge) and seamlessly
 * falls back to an offline canvas computer-vision analyzer (YCbCr skin-tone clustering +
 * frame-diff motion + luminance/obstruction detection + horizontal centroid head-pose tracking).
 * Requires zero external CDN model downloads so it works reliably offline and inside iframes.
 */

export interface DetectedFaceBox {
  x: number; // normalized 0..1
  y: number;
  width: number;
  height: number;
}

export interface FaceTrackingResult {
  faceCount: number;
  boxes: DetectedFaceBox[];
  gazeStatus: 'center' | 'left' | 'right' | 'down' | 'up' | 'off_frame';
  headPoseScore: number; // 0..100 (100 = dead center)
  lightingScore: number; // 0..100
  cameraBlocked: boolean;
  motionEnergy: number; // 0..100 (frame difference inside face box — used for liveness)
  trackerMode: 'native_face_detector' | 'cv_hybrid';
}

interface NativeFaceDetector {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<{
    boundingBox: { x: number; y: number; width: number; height: number };
  }[]>;
}

const SAMPLE_W = 160;
const SAMPLE_H = 120;

export class FaceAndProctorEngine {
  private sampleCanvas: HTMLCanvasElement;
  private sampleCtx: CanvasRenderingContext2D | null;
  private prevGray: Uint8Array | null = null;
  private nativeDetector: NativeFaceDetector | null = null;
  private nativeUnavailable = false;

  constructor() {
    this.sampleCanvas = document.createElement('canvas');
    this.sampleCanvas.width = SAMPLE_W;
    this.sampleCanvas.height = SAMPLE_H;
    this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });

    const win = window as unknown as { FaceDetector?: new (opts?: { maxDetectedFaces?: number; fastMode?: boolean }) => NativeFaceDetector };
    if (typeof win.FaceDetector === 'function') {
      try {
        this.nativeDetector = new win.FaceDetector({ maxDetectedFaces: 5, fastMode: true });
      } catch {
        this.nativeDetector = null;
        this.nativeUnavailable = true;
      }
    } else {
      this.nativeUnavailable = true;
    }
  }

  async analyze(video: HTMLVideoElement): Promise<FaceTrackingResult> {
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight || !this.sampleCtx) {
      return {
        faceCount: 0,
        boxes: [],
        gazeStatus: 'off_frame',
        headPoseScore: 0,
        lightingScore: 0,
        cameraBlocked: false,
        motionEnergy: 0,
        trackerMode: 'cv_hybrid',
      };
    }

    // Draw mirrored frame into low-res analysis canvas so left/right match what user sees
    this.sampleCtx.save();
    this.sampleCtx.translate(SAMPLE_W, 0);
    this.sampleCtx.scale(-1, 1);
    this.sampleCtx.drawImage(video, 0, 0, SAMPLE_W, SAMPLE_H);
    this.sampleCtx.restore();

    const frame = this.sampleCtx.getImageData(0, 0, SAMPLE_W, SAMPLE_H);
    const data = frame.data;

    // 1. Luminance, obstruction check, and motion energy
    let sumLum = 0;
    let sumLumSq = 0;
    let diffSum = 0;
    const totalPixels = SAMPLE_W * SAMPLE_H;
    const gray = new Uint8Array(totalPixels);

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      gray[p] = lum;
      sumLum += lum;
      sumLumSq += lum * lum;
      if (this.prevGray) {
        diffSum += Math.abs(lum - this.prevGray[p]);
      }
    }
    this.prevGray = gray;

    const meanLum = sumLum / totalPixels;
    const varianceLum = Math.max(0, sumLumSq / totalPixels - meanLum * meanLum);
    const stdLum = Math.sqrt(varianceLum);
    const cameraBlocked = meanLum < 18 || stdLum < 8;
    const lightingScore = Math.max(
      0,
      Math.min(100, Math.round(meanLum < 120 ? (meanLum / 120) * 95 : 100 - Math.max(0, meanLum - 190) * 0.8))
    );
    const motionEnergy = Math.min(100, Math.round((diffSum / totalPixels) * 6));

    if (cameraBlocked) {
      return {
        faceCount: 0,
        boxes: [],
        gazeStatus: 'off_frame',
        headPoseScore: 0,
        lightingScore,
        cameraBlocked: true,
        motionEnergy,
        trackerMode: this.nativeDetector ? 'native_face_detector' : 'cv_hybrid',
      };
    }

    // 2. Try native browser FaceDetector first when supported
    if (this.nativeDetector && !this.nativeUnavailable) {
      try {
        const faces = await this.nativeDetector.detect(this.sampleCanvas);
        const boxes: DetectedFaceBox[] = faces.map((f) => ({
          x: Math.max(0, f.boundingBox.x / SAMPLE_W),
          y: Math.max(0, f.boundingBox.y / SAMPLE_H),
          width: Math.min(1, f.boundingBox.width / SAMPLE_W),
          height: Math.min(1, f.boundingBox.height / SAMPLE_H),
        }));
        const primary = boxes[0];
        const { gazeStatus, headPoseScore } = primary
          ? this.computeGazeFromBox(primary)
          : { gazeStatus: 'off_frame' as const, headPoseScore: 0 };
        return {
          faceCount: boxes.length,
          boxes,
          gazeStatus,
          headPoseScore,
          lightingScore,
          cameraBlocked: false,
          motionEnergy,
          trackerMode: 'native_face_detector',
        };
      } catch {
        this.nativeUnavailable = true;
      }
    }

    // 3. Offline YCbCr Skin-Chroma Connected Cluster Fallback (works across all browsers & iframes)
    const gridCols = 20;
    const gridRows = 15;
    const cellW = SAMPLE_W / gridCols;
    const cellH = SAMPLE_H / gridRows;
    const skinDensity = new Float32Array(gridCols * gridRows);

    for (let y = 0; y < SAMPLE_H; y++) {
      const gy = Math.floor(y / cellH);
      for (let x = 0; x < SAMPLE_W; x++) {
        const idx = (y * SAMPLE_W + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        const yVal = 0.299 * r + 0.587 * g + 0.114 * b;
        if (yVal > 45 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) {
          const gx = Math.floor(x / cellW);
          skinDensity[gy * gridCols + gx] += 1;
        }
      }
    }

    const cellArea = cellW * cellH;
    const active = new Uint8Array(gridCols * gridRows);
    for (let i = 0; i < skinDensity.length; i++) {
      if (skinDensity[i] / cellArea >= 0.28) active[i] = 1;
    }

    // Connected component clustering
    const visited = new Uint8Array(gridCols * gridRows);
    const clusters: DetectedFaceBox[] = [];

    for (let gy = 0; gy < gridRows; gy++) {
      for (let gx = 0; gx < gridCols; gx++) {
        const start = gy * gridCols + gx;
        if (!active[start] || visited[start]) continue;

        let minX = gx, maxX = gx, minY = gy, maxY = gy, count = 0;
        const stack = [start];
        visited[start] = 1;

        while (stack.length > 0) {
          const curr = stack.pop()!;
          const cy = Math.floor(curr / gridCols);
          const cx = curr % gridCols;
          count++;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;

          const neighbors = [
            [cx - 1, cy],
            [cx + 1, cy],
            [cx, cy - 1],
            [cx, cy + 1],
          ];
          for (const [nx, ny] of neighbors) {
            if (nx < 0 || ny < 0 || nx >= gridCols || ny >= gridRows) continue;
            const nIdx = ny * gridCols + nx;
            if (active[nIdx] && !visited[nIdx]) {
              visited[nIdx] = 1;
              stack.push(nIdx);
            }
          }
        }

        // Ignore tiny noise spots or lower-corner hands
        const boxW = (maxX - minX + 1) / gridCols;
        const boxH = (maxY - minY + 1) / gridRows;
        if (count >= 4 && boxW >= 0.1 && boxH >= 0.13 && minY < gridRows * 0.78) {
          clusters.push({
            x: Math.max(0, minX / gridCols - 0.02),
            y: Math.max(0, minY / gridRows - 0.02),
            width: Math.min(1, boxW + 0.04),
            height: Math.min(1, boxH + 0.05),
          });
        }
      }
    }

    clusters.sort((a, b) => b.width * b.height - a.width * a.height);
    const significantFaces = clusters.slice(0, 4);
    const primary = significantFaces[0];
    const { gazeStatus, headPoseScore } = primary
      ? this.computeGazeFromBox(primary)
      : { gazeStatus: 'off_frame' as const, headPoseScore: 0 };

    return {
      faceCount: significantFaces.length,
      boxes: significantFaces,
      gazeStatus,
      headPoseScore,
      lightingScore,
      cameraBlocked: false,
      motionEnergy,
      trackerMode: 'cv_hybrid',
    };
  }

  private computeGazeFromBox(box: DetectedFaceBox): {
    gazeStatus: FaceTrackingResult['gazeStatus'];
    headPoseScore: number;
  } {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const dx = cx - 0.5;
    const dy = cy - 0.44;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const headPoseScore = Math.max(0, Math.min(100, Math.round(100 - dist * 165)));

    if (dx < -0.16) return { gazeStatus: 'left', headPoseScore };
    if (dx > 0.16) return { gazeStatus: 'right', headPoseScore };
    if (dy > 0.19) return { gazeStatus: 'down', headPoseScore };
    if (dy < -0.2) return { gazeStatus: 'up', headPoseScore };
    return { gazeStatus: 'center', headPoseScore };
  }

  dispose() {
    this.prevGray = null;
    this.nativeDetector = null;
  }
}

export function captureCompressedSnapshot(
  video: HTMLVideoElement,
  maxWidth = 640,
  quality = 0.72,
  mirror = false
): string | null {
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const w = Math.max(160, Math.round(video.videoWidth * scale));
  const h = Math.max(120, Math.round(video.videoHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  if (mirror) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

export function drawFaceTrackingOverlay(
  canvas: HTMLCanvasElement,
  result: FaceTrackingResult,
  label = 'VERIFIED TRACK'
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (result.cameraBlocked) {
    ctx.fillStyle = 'rgba(233, 75, 60, 0.25)';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 14px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CAMERA OBSTRUCTED', w / 2, h / 2);
    return;
  }

  if (result.boxes.length === 0) {
    // Dashed center guide silhouette
    ctx.strokeStyle = 'rgba(240, 196, 60, 0.75)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(w * 0.28, h * 0.14, w * 0.44, h * 0.7);
    ctx.setLineDash([]);
    ctx.fillStyle = '#F0C43C';
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ALIGN FACE INSIDE FRAME', w / 2, h * 0.11);
    return;
  }

  result.boxes.forEach((box, idx) => {
    const x = box.x * w;
    const y = box.y * h;
    const bw = box.width * w;
    const bh = box.height * h;
    const isMulti = result.boxes.length > 1;
    const isOff = result.gazeStatus !== 'center';
    const color = isMulti ? '#E94B3C' : isOff ? '#F0C43C' : '#2BB673';
    const corner = Math.max(12, Math.min(26, bw * 0.22));

    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;

    // 4 crisp HUD reticle corners
    ctx.beginPath();
    ctx.moveTo(x, y + corner); ctx.lineTo(x, y); ctx.lineTo(x + corner, y);
    ctx.moveTo(x + bw - corner, y); ctx.lineTo(x + bw, y); ctx.lineTo(x + bw, y + corner);
    ctx.moveTo(x, y + bh - corner); ctx.lineTo(x, y + bh); ctx.lineTo(x + corner, y + bh);
    ctx.moveTo(x + bw - corner, y + bh); ctx.lineTo(x + bw, y + bh); ctx.lineTo(x + bw, y + bh - corner);
    ctx.stroke();

    // Subtle bounding tint
    ctx.fillStyle = isMulti ? 'rgba(233, 75, 60, 0.08)' : isOff ? 'rgba(240, 196, 60, 0.06)' : 'rgba(43, 182, 115, 0.06)';
    ctx.fillRect(x, y, bw, bh);

    // Tag bar
    const tag = isMulti ? `FACE #${idx + 1} ALERT` : idx === 0 ? `${label} · ${result.gazeStatus.toUpperCase()}` : `FACE #${idx + 1}`;
    ctx.fillStyle = color;
    const tagW = Math.min(bw + 40, Math.max(110, tag.length * 6.8 + 14));
    ctx.fillRect(x, Math.max(0, y - 20), tagW, 18);
    ctx.fillStyle = isMulti ? '#FFFFFF' : '#063B47';
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(tag, x + 6, Math.max(13, y - 7));
  });
}
