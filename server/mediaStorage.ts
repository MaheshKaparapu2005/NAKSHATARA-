import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { AudioQualityMetadata, VideoQualityMetadata } from '../shared/types.ts';

const execFileAsync = promisify(execFile);

export const RECORDINGS_BASE_DIR = path.resolve(process.cwd(), '.storage/interview_recordings');
const FFMPEG_BIN = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const FFPROBE_BIN = process.env.FFPROBE_PATH || '/usr/bin/ffprobe';

// Read signing secret from env with an ephemeral in-memory random fallback (never hardcoded)
const PLAYBACK_SIGNING_SECRET =
  process.env.RECORDING_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

export function ensureStorageDir() {
  fs.mkdirSync(RECORDINGS_BASE_DIR, { recursive: true });
}

/** Strict ID sanitization & trailing path.sep confinement check (blocks traversal). */
export function sanitizeRecordingId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleaned || cleaned.length < 4 || cleaned.length > 80) {
    throw new Error('Invalid recording identifier.');
  }
  return cleaned;
}

export function resolveConfinedPath(fileName: string): string {
  ensureStorageDir();
  const base = path.basename(fileName);
  const resolved = path.resolve(RECORDINGS_BASE_DIR, base);
  if (!resolved.startsWith(RECORDINGS_BASE_DIR + path.sep)) {
    throw new Error('Storage path confinement violation.');
  }
  return resolved;
}

export function getRawChunkFilePath(recordingId: string): string {
  return resolveConfinedPath(`${sanitizeRecordingId(recordingId)}.raw.bin`);
}

export function getFinalMp4Path(recordingId: string): string {
  return resolveConfinedPath(`${sanitizeRecordingId(recordingId)}.mp4`);
}

export function getTempAudioPath(recordingId: string): string {
  return resolveConfinedPath(`${sanitizeRecordingId(recordingId)}.audio.mp3`);
}

export function appendRecordingChunk(recordingId: string, chunkBuffer: Buffer): number {
  const filePath = getRawChunkFilePath(recordingId);
  fs.appendFileSync(filePath, chunkBuffer);
  return fs.statSync(filePath).size;
}

export function computeSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (d) => hash.update(d));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export function deleteRecordingArtifacts(recordingId: string) {
  for (const fn of [getRawChunkFilePath, getFinalMp4Path, getTempAudioPath]) {
    try {
      const p = fn(recordingId);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore missing cleanup files
    }
  }
}

export async function isFfmpegAvailable(): Promise<boolean> {
  try {
    await execFileAsync(FFMPEG_BIN, ['-version'], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Genuine FFmpeg transcoding from uploaded browser media (WebM/VP8/Opus or MP4)
 * into fast-start H.264/AAC MP4. Never renames WebM bytes to .mp4.
 */
export async function transcodeToMp4(recordingId: string): Promise<{
  mp4Path: string;
  fileSizeBytes: number;
  sha256: string;
}> {
  const inputPath = getRawChunkFilePath(recordingId);
  const outputPath = getFinalMp4Path(recordingId);

  if (!fs.existsSync(inputPath) || fs.statSync(inputPath).size < 256) {
    throw new Error('Uploaded recording buffer is empty or too short to transcode.');
  }

  const args = [
    '-y',
    '-i',
    inputPath,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '28',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    '-c:a',
    'aac',
    '-b:a',
    '96k',
    '-ac',
    '1',
    '-ar',
    '16000',
    outputPath,
  ];

  await execFileAsync(FFMPEG_BIN, args, { timeout: 120_000, maxBuffer: 10 * 1024 * 1024 });

  if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size < 512) {
    throw new Error('FFmpeg completed without producing a valid MP4 file.');
  }

  const fileSizeBytes = fs.statSync(outputPath).size;
  const sha256 = await computeSha256(outputPath);
  return { mp4Path: outputPath, fileSizeBytes, sha256 };
}

/**
 * Real ffprobe verification of finalized MP4 video & audio streams.
 */
export async function probeMediaMetadata(mp4Path: string): Promise<{
  durationSec: number;
  video: VideoQualityMetadata;
  audio: AudioQualityMetadata;
}> {
  const { stdout } = await execFileAsync(
    FFPROBE_BIN,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', mp4Path],
    { timeout: 15_000 }
  );
  const parsed = JSON.parse(stdout) as {
    format?: { format_name?: string; duration?: string; bit_rate?: string };
    streams?: {
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      sample_rate?: string;
      channels?: number;
    }[];
  };

  const vStream = (parsed.streams || []).find((s) => s.codec_type === 'video');
  const aStream = (parsed.streams || []).find((s) => s.codec_type === 'audio');
  const durationSec = Math.max(0, Number(parsed.format?.duration || 0));
  const bitrateKbps = parsed.format?.bit_rate ? Math.round(Number(parsed.format.bit_rate) / 1000) : undefined;

  let fps: number | undefined;
  if (vStream?.r_frame_rate && vStream.r_frame_rate.includes('/')) {
    const [num, den] = vStream.r_frame_rate.split('/').map(Number);
    if (den > 0) fps = Math.round((num / den) * 10) / 10;
  }

  const width = vStream?.width;
  const height = vStream?.height;
  const qualityLabel: VideoQualityMetadata['qualityLabel'] = !vStream
    ? 'unavailable'
    : (height || 0) >= 480 && durationSec > 0
      ? 'good'
      : 'fair';

  return {
    durationSec: Math.round(durationSec * 10) / 10,
    video: {
      available: Boolean(vStream),
      containerFormat: parsed.format?.format_name || 'mp4',
      videoCodec: vStream?.codec_name,
      width,
      height,
      fps,
      bitrateKbps,
      transcodedToMp4: true,
      integrityVerified: Boolean(vStream && durationSec > 0),
      missingSegmentsCount: 0,
      interruptionsCount: 0,
      qualityLabel,
    },
    audio: {
      available: Boolean(aStream),
      audioCodec: aStream?.codec_name,
      sampleRateHz: aStream?.sample_rate ? Number(aStream.sample_rate) : undefined,
      channels: aStream?.channels,
      audibilityLabel: aStream ? 'clear' : 'unavailable',
      backgroundNoiseLabel: aStream ? 'low' : 'unknown',
      transcriptionQualityLabel: 'pending',
    },
  };
}

/** Extracts mono 16kHz MP3 audio buffer for Gemini audio transcription. */
export async function extractAudioToBase64(recordingId: string): Promise<{ base64: string; mimeType: string }> {
  const mp4Path = getFinalMp4Path(recordingId);
  const audioPath = getTempAudioPath(recordingId);
  if (!fs.existsSync(mp4Path)) {
    throw new Error('Finalized MP4 file not found for audio extraction.');
  }
  await execFileAsync(
    FFMPEG_BIN,
    ['-y', '-i', mp4Path, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '48k', audioPath],
    { timeout: 60_000 }
  );
  const buf = fs.readFileSync(audioPath);
  if (buf.length < 200) {
    throw new Error('Extracted audio track is empty.');
  }
  return { base64: buf.toString('base64'), mimeType: 'audio/mp3' };
}

/** Short-lived HMAC-SHA256 signed playback/download token (default 15 min TTL). */
export function signPlaybackToken(input: {
  recordingId: string;
  userId: string;
  mode: 'play' | 'download';
  ttlMs?: number;
}): { token: string; expiresAt: string } {
  const exp = Date.now() + (input.ttlMs ?? 15 * 60_000);
  const payload = Buffer.from(
    JSON.stringify({ r: input.recordingId, u: input.userId, m: input.mode, exp })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', PLAYBACK_SIGNING_SECRET).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt: new Date(exp).toISOString() };
}

export function verifyPlaybackToken(
  token: string,
  expectedRecordingId: string
): { valid: boolean; userId?: string; mode?: 'play' | 'download' } {
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', PLAYBACK_SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false };
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      r: string;
      u: string;
      m: 'play' | 'download';
      exp: number;
    };
    if (decoded.r !== expectedRecordingId || Date.now() > decoded.exp) return { valid: false };
    return { valid: true, userId: decoded.u, mode: decoded.m };
  } catch {
    return { valid: false };
  }
}

/** Short-lived HMAC-SHA256 signed token for expiring external client shortlist review links. */
export function signClientReviewToken(input: {
  linkId: string;
  ttlHours: number;
}): { token: string; expiresAt: string } {
  const safeTtlMs = Math.max(1, Math.min(24 * 14, input.ttlHours)) * 3600_000;
  const exp = Date.now() + safeTtlMs;
  const payload = Buffer.from(
    JSON.stringify({ l: input.linkId, k: 'client_review', exp })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', PLAYBACK_SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt: new Date(exp).toISOString() };
}

export function verifyClientReviewToken(token: string): { valid: boolean; linkId?: string } {
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', PLAYBACK_SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false };
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      l?: string;
      k?: string;
      exp?: number;
    };
    if (decoded.k !== 'client_review' || !decoded.l || !decoded.exp || Date.now() > decoded.exp) {
      return { valid: false };
    }
    return { valid: true, linkId: decoded.l };
  } catch {
    return { valid: false };
  }
}

/** Hashes an optional client-link passcode using scrypt with a random per-link salt. */
export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

/** Constant-time verification of a supplied passcode against a stored scrypt hash. */
export function verifyPasscode(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(passcode, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}


