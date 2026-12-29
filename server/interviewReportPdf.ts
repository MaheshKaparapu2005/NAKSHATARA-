import PDFDocument from 'pdfkit';
import type { InterviewRecordingRecord } from '../shared/types.ts';

const COLORS = {
  deepTeal: '#063B47',
  teal: '#0D6472',
  tealLight: '#E7F3F8',
  mint: '#1D8F59',
  mintDark: '#146B41',
  mintBg: '#E8F8F0',
  mintBorder: '#BCEAD2',
  amber: '#8A6204',
  amberBg: '#FFF8E1',
  amberBorder: '#F0D98A',
  gold: '#F0C43C',
  surface: '#F3F8FB',
  border: '#DCE7EE',
  ink: '#0C232B',
  muted: '#526872',
  white: '#FFFFFF',
  barTrack: '#E3EEF3',
};

const PAGE_MARGIN = 46;
const CONTENT_BOTTOM_Y = 742; // Safe threshold on A4 (height 841.89) before footer

function cleanText(value: unknown, fallback = '—'): string {
  if (value === null || value === undefined) return fallback;
  const s = String(value)
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  return s.length > 0 ? s : fallback;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function formatDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return cleanText(iso);
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  });
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function humanizeStatus(status?: string): string {
  if (!status) return 'Pending';
  return status
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export type ReportExportMode = 'internal' | 'client';

/** Builds a safe ASCII filename for Content-Disposition attachment header. */
export function buildSafeReportFilename(
  rec: Pick<InterviewRecordingRecord, 'id' | 'candidateName'>,
  mode: ReportExportMode = 'internal'
): string {
  const safeName =
    mode === 'client'
      ? 'redacted'
      : cleanText(rec.candidateName, 'candidate')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40) || 'candidate';
  const safeId =
    cleanText(rec.id, 'report')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 40) || 'report';
  const suffix = mode === 'client' ? 'client-packet' : 'interview-report';
  return `nakshatara-${suffix}-${safeName}-${safeId}.pdf`;
}

function escapeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Builds a safe comparison summary CSV for multi-candidate ZIP bundles. */
export function buildComparisonCsv(
  records: InterviewRecordingRecord[],
  mode: ReportExportMode = 'internal'
): string {
  const headers = [
    'Recording ID',
    mode === 'client' ? 'Candidate Reference' : 'Candidate Name',
    ...(mode === 'client' ? [] : ['Candidate Email']),
    'Role',
    'Client',
    'Interview Type',
    'Duration (sec)',
    'Analysis Status',
    'Overall Weighted Score',
    'Technical',
    'Correctness',
    'Problem Solving',
    'Relevance',
    'Completeness',
    'Communication',
    ...(mode === 'client' ? [] : ['HR Decision', 'HR Reviewer']),
  ];
  const rows = records.map((r) => {
    const ps = r.aiAnalysisStatus === 'completed' ? r.performanceScore : undefined;
    const candidateRef = `Candidate ${cleanText(r.id).slice(-6).toUpperCase()}`;
    return [
      r.id,
      mode === 'client' ? candidateRef : r.candidateName,
      ...(mode === 'client' ? [] : [r.candidateEmail]),
      r.jobTitle,
      r.clientName || '',
      r.interviewType,
      Math.round(r.videoDurationSec || 0),
      r.aiAnalysisStatus,
      ps ? ps.overallScore : '',
      ps ? ps.technicalScore : '',
      ps ? ps.correctnessScore : '',
      ps ? ps.problemSolvingScore : '',
      ps ? ps.relevanceScore : '',
      ps ? ps.completenessScore : '',
      ps ? ps.communicationScore : '',
      ...(mode === 'client'
        ? []
        : [r.hrReview ? humanizeStatus(r.hrReview.decision) : 'Pending', r.hrReview?.reviewerName || '']),
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

function redactContactInfo(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED EMAIL]')
    .replace(/(?:\+?\d[\d\s\-()]{7,}\d)/g, '[REDACTED PHONE]');
}

function drawSectionHeading(doc: PDFKit.PDFDocument, title: string, subtitle?: string) {
  const width = doc.page.width - PAGE_MARGIN * 2;
  const y = doc.y;
  doc.rect(PAGE_MARGIN, y + 1, 4, 15).fill(COLORS.teal);
  doc
    .font('Helvetica-Bold')
    .fontSize(12)
    .fillColor(COLORS.deepTeal)
    .text(title, PAGE_MARGIN + 11, y, { width: width - 11 });
  if (subtitle) {
    doc
      .font('Helvetica')
      .fontSize(8.2)
      .fillColor(COLORS.muted)
      .text(subtitle, PAGE_MARGIN + 11, doc.y + 1, { width: width - 11 });
  }
  doc.moveDown(0.5);
  doc
    .moveTo(PAGE_MARGIN, doc.y)
    .lineTo(PAGE_MARGIN + width, doc.y)
    .strokeColor(COLORS.border)
    .lineWidth(0.75)
    .stroke();
  doc.y += 10;
}

function ensureSpace(doc: PDFKit.PDFDocument, minHeight: number) {
  if (doc.y + minHeight > CONTENT_BOTTOM_Y) {
    doc.addPage();
    doc.y = PAGE_MARGIN;
  }
}

function drawScoreBar(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  totalWidth: number,
  label: string,
  score: number,
  weightPct?: number
) {
  const clamped = Math.max(0, Math.min(100, Math.round(score || 0)));
  const labelW = 148;
  const valueW = 72;
  const barX = x + labelW;
  const barW = Math.max(80, totalWidth - labelW - valueW - 10);

  doc
    .font('Helvetica-Bold')
    .fontSize(8.8)
    .fillColor(COLORS.ink)
    .text(label, x, y + 1, { width: labelW - 6, lineBreak: false });

  // Track
  doc.roundedRect(barX, y + 3, barW, 8, 4).fill(COLORS.barTrack);
  // Fill color by threshold
  const fillColor = clamped >= 75 ? COLORS.mint : clamped >= 55 ? COLORS.teal : '#C98A12';
  const fillW = Math.max(clamped > 0 ? 6 : 0, (barW * clamped) / 100);
  if (fillW > 0) {
    doc.roundedRect(barX, y + 3, fillW, 8, 4).fill(fillColor);
  }

  const rightText = weightPct !== undefined ? `${clamped}/100  (${weightPct}%)` : `${clamped}/100`;
  doc
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .fillColor(COLORS.deepTeal)
    .text(rightText, barX + barW + 8, y + 1, { width: valueW, align: 'right', lineBreak: false });
}

function drawInfoCell(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  label: string,
  value: string
) {
  doc
    .font('Helvetica-Bold')
    .fontSize(7)
    .fillColor(COLORS.muted)
    .text(label.toUpperCase(), x, y, { width: w, lineBreak: false });
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor(COLORS.ink)
    .text(value, x, y + 10, { width: w, ellipsis: true, lineBreak: false });
}

/**
 * Generates an executive, multi-page PDF candidate interview performance report.
 * Never invents missing scores, transcripts, or evaluation findings.
 */
export function generateInterviewReportPdf(
  rec: InterviewRecordingRecord,
  generatedBy: string,
  options?: { mode?: ReportExportMode }
): Promise<Buffer> {
  const mode: ReportExportMode = options?.mode === 'client' ? 'client' : 'internal';
  const isClient = mode === 'client';
  const candidateLabel = isClient
    ? `Candidate Ref #${cleanText(rec.id).slice(-6).toUpperCase()}`
    : cleanText(rec.candidateName);
  const sanitizeForMode = (value: unknown, fallback = '—') => {
    const t = cleanText(value, fallback);
    return isClient ? redactContactInfo(t) : t;
  };

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: PAGE_MARGIN,
      bufferPages: true,
      info: {
        Title: isClient
          ? `Client Submission Packet - ${candidateLabel}`
          : `Candidate Interview Report - ${candidateLabel}`,
        Author: 'NAKSHATARA AI HR Intelligence Center',
        Subject: `Interview Performance Report (${cleanText(rec.jobTitle, 'Role')})`,
        Creator: 'NAKSHATARA AI',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const contentW = pageWidth - PAGE_MARGIN * 2;
    const generatedAt = formatDate(new Date().toISOString());

    // ---------------------------------------------------------------------
    // PAGE 1 BRANDED HEADER BANNER
    // ---------------------------------------------------------------------
    doc.rect(0, 0, pageWidth, 108).fill(COLORS.deepTeal);
    doc.rect(0, 104, pageWidth, 4).fill(isClient ? COLORS.mint : COLORS.gold);

    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor(isClient ? '#BCEAD2' : COLORS.gold)
      .text(
        isClient
          ? 'NAKSHATARA AI  ·  CLIENT SUBMISSION PACKET (CONTACT REDACTED)'
          : 'NAKSHATARA AI  ·  HR INTERVIEW INTELLIGENCE CENTER',
        PAGE_MARGIN,
        24,
        { width: contentW - 150 }
      );

    doc
      .font('Helvetica-Bold')
      .fontSize(20)
      .fillColor(COLORS.white)
      .text(
        isClient ? 'Candidate Evaluation Packet' : 'Candidate Interview Performance Report',
        PAGE_MARGIN,
        41,
        { width: contentW - 150 }
      );

    doc
      .font('Helvetica')
      .fontSize(8.8)
      .fillColor('#CFE3EA')
      .text(
        `${candidateLabel}  ·  ${cleanText(rec.jobTitle)}${rec.clientName ? `  ·  ${cleanText(rec.clientName)}` : ''}`,
        PAGE_MARGIN,
        72,
        { width: contentW - 150 }
      );

    // Right metadata badge in header
    doc.roundedRect(pageWidth - PAGE_MARGIN - 138, 24, 138, 60, 6).fill('#0D4F5E');
    doc
      .font('Helvetica-Bold')
      .fontSize(6.8)
      .fillColor('#B6D6DF')
      .text(isClient ? 'CLIENT-READY · PII REDACTED' : 'CONFIDENTIAL HR REPORT', pageWidth - PAGE_MARGIN - 128, 33, { width: 118, align: 'right' });
    doc
      .font('Helvetica-Bold')
      .fontSize(7.6)
      .fillColor(COLORS.white)
      .text(`ID: ${cleanText(rec.id)}`, pageWidth - PAGE_MARGIN - 128, 46, {
        width: 118,
        align: 'right',
        ellipsis: true,
      });
    doc
      .font('Helvetica')
      .fontSize(7)
      .fillColor('#CFE3EA')
      .text(`Generated: ${generatedAt}`, pageWidth - PAGE_MARGIN - 128, 60, {
        width: 118,
        align: 'right',
      });

    doc.y = 128;

    // ---------------------------------------------------------------------
    // SECTION 1: CANDIDATE & SESSION SUMMARY
    // ---------------------------------------------------------------------
    drawSectionHeading(doc, '1. Candidate & Interview Session Summary');

    const cardTop = doc.y;
    const cardH = 104;
    doc.roundedRect(PAGE_MARGIN, cardTop, contentW, cardH, 6).fill(COLORS.surface).strokeColor(COLORS.border).lineWidth(0.75).stroke();

    const colW = (contentW - 36) / 3;
    const c1 = PAGE_MARGIN + 14;
    const c2 = c1 + colW + 4;
    const c3 = c2 + colW + 4;

    drawInfoCell(doc, c1, cardTop + 12, colW, isClient ? 'Candidate Reference' : 'Candidate Name', candidateLabel);
    drawInfoCell(doc, c2, cardTop + 12, colW, 'Candidate Email', isClient ? '[Redacted for Client Sharing]' : cleanText(rec.candidateEmail));
    drawInfoCell(doc, c3, cardTop + 12, colW, 'Role / Requirement', cleanText(rec.jobTitle));

    drawInfoCell(doc, c1, cardTop + 42, colW, 'Client Account', cleanText(rec.clientName, 'Internal / Unassigned'));
    drawInfoCell(doc, c2, cardTop + 42, colW, 'Interview Type', cleanText(rec.interviewType));
    drawInfoCell(doc, c3, cardTop + 42, colW, 'Session Status', humanizeStatus(rec.completionStatus));

    drawInfoCell(doc, c1, cardTop + 72, colW, 'Recorded Start', formatDate(rec.recordingStartTime));
    drawInfoCell(doc, c2, cardTop + 72, colW, 'Duration / Size', `${formatDuration(rec.videoDurationSec)}  ·  ${formatBytes(rec.fileSizeBytes)}`);
    drawInfoCell(
      doc,
      c3,
      cardTop + 72,
      colW,
      'Candidate Consent',
      rec.consentGranted ? `Verified (${formatDate(rec.consentGrantedAt)})` : 'Not recorded'
    );

    doc.y = cardTop + cardH + 14;

    // Technical Verification Strip
    if (rec.videoMetadata || rec.audioMetadata) {
      const stripY = doc.y;
      const stripH = 44;
      doc.roundedRect(PAGE_MARGIN, stripY, contentW, stripH, 5).fill(COLORS.white).strokeColor(COLORS.border).lineWidth(0.75).stroke();
      const qW = (contentW - 28) / 4;
      drawInfoCell(
        doc,
        PAGE_MARGIN + 12,
        stripY + 10,
        qW,
        'Container & Codecs',
        `${cleanText(rec.recordingFormat).toUpperCase()} · ${cleanText(rec.videoMetadata?.videoCodec)} / ${cleanText(rec.audioMetadata?.audioCodec)}`
      );
      drawInfoCell(
        doc,
        PAGE_MARGIN + 12 + qW,
        stripY + 10,
        qW,
        'Resolution & FPS',
        rec.videoMetadata?.width && rec.videoMetadata?.height
          ? `${rec.videoMetadata.width}×${rec.videoMetadata.height} (${rec.videoMetadata.fps || '—'} fps)`
          : '—'
      );
      drawInfoCell(
        doc,
        PAGE_MARGIN + 12 + qW * 2,
        stripY + 10,
        qW,
        'Media Integrity',
        rec.videoMetadata?.integrityVerified ? 'Verified MP4 (ffprobe)' : 'Pending Verification'
      );
      drawInfoCell(
        doc,
        PAGE_MARGIN + 12 + qW * 3,
        stripY + 10,
        qW,
        'Audio Quality',
        humanizeStatus(rec.audioMetadata?.audibilityLabel || 'unknown')
      );
      doc.y = stripY + stripH + 18;
    }

    // ---------------------------------------------------------------------
    // SECTION 2: OVERALL WEIGHTED PERFORMANCE SCORE
    // ---------------------------------------------------------------------
    ensureSpace(doc, 220);
    drawSectionHeading(
      doc,
      '2. Overall Weighted Performance Evaluation',
      'Evaluated strictly from answer content and transcript evidence — zero facial expression, emotion, accent, or eye-contact scoring.'
    );

    if (rec.aiAnalysisStatus === 'completed' && rec.performanceScore) {
      const ps = rec.performanceScore;
      const boxY = doc.y;
      const scoreBoxW = 132;
      const barsX = PAGE_MARGIN + scoreBoxW + 18;
      const barsW = contentW - scoreBoxW - 18;

      // Left Overall Score Tile
      doc.roundedRect(PAGE_MARGIN, boxY, scoreBoxW, 118, 6).fill(COLORS.deepTeal);
      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor('#B6D6DF')
        .text('WEIGHTED OVERALL', PAGE_MARGIN + 10, boxY + 16, { width: scoreBoxW - 20, align: 'center' });
      doc
        .font('Helvetica-Bold')
        .fontSize(36)
        .fillColor(COLORS.gold)
        .text(String(ps.overallScore), PAGE_MARGIN + 10, boxY + 34, { width: scoreBoxW - 20, align: 'center' });
      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor('#CFE3EA')
        .text('out of 100', PAGE_MARGIN + 10, boxY + 76, { width: scoreBoxW - 20, align: 'center' });
      const ratingLabel =
        ps.overallScore >= 85
          ? 'Strong Hire Signal'
          : ps.overallScore >= 70
            ? 'Recommended'
            : ps.overallScore >= 55
              ? 'Needs Review'
              : 'Below Benchmark';
      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor(COLORS.white)
        .text(ratingLabel, PAGE_MARGIN + 10, boxY + 95, { width: scoreBoxW - 20, align: 'center' });

      // Right 6 Weighted Rubric Bars
      const w = ps.weightsUsed;
      const metrics: Array<{ label: string; score: number; weight: number }> = [
        { label: 'Technical Knowledge', score: ps.technicalScore, weight: w.technicalKnowledge },
        { label: 'Answer Correctness', score: ps.correctnessScore, weight: w.answerCorrectness },
        { label: 'Problem Solving', score: ps.problemSolvingScore, weight: w.problemSolving },
        { label: 'Answer Relevance', score: ps.relevanceScore, weight: w.answerRelevance },
        { label: 'Answer Completeness', score: ps.completenessScore, weight: w.answerCompleteness },
        { label: 'Communication Clarity', score: ps.communicationScore, weight: w.communicationClarity },
      ];
      metrics.forEach((m, i) => {
        drawScoreBar(doc, barsX, boxY + 4 + i * 19, barsW, m.label, m.score, m.weight);
      });

      doc.y = boxY + 132;

      // Executive Summary
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor(COLORS.deepTeal)
        .text('Executive Summary', PAGE_MARGIN, doc.y);
      doc.moveDown(0.2);
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor(COLORS.ink)
        .text(cleanText(ps.executiveSummary), PAGE_MARGIN, doc.y, {
          width: contentW,
          lineGap: 2.5,
        });
      doc.moveDown(0.7);

      // Strengths & Improvement Areas side-by-side
      const strengthsList = ps.strengths.length > 0 ? ps.strengths : ['No specific strengths recorded.'];
      const weaknessesList = ps.weaknesses.length > 0 ? ps.weaknesses : ['No specific improvement areas recorded.'];
      const halfW = (contentW - 12) / 2;

      const sText = strengthsList.map((s) => `•  ${cleanText(s)}`).join('\n');
      const wText = weaknessesList.map((s) => `•  ${cleanText(s)}`).join('\n');
      doc.font('Helvetica').fontSize(8.4);
      const sH = doc.heightOfString(sText, { width: halfW - 20, lineGap: 2 }) + 34;
      const wH = doc.heightOfString(wText, { width: halfW - 20, lineGap: 2 }) + 34;
      const swH = Math.max(sH, wH, 62);

      ensureSpace(doc, swH + 22);
      const swY = doc.y;

      doc.roundedRect(PAGE_MARGIN, swY, halfW, swH, 6).fill(COLORS.mintBg).strokeColor(COLORS.mintBorder).lineWidth(0.75).stroke();
      doc.font('Helvetica-Bold').fontSize(8.8).fillColor(COLORS.mintDark).text('Evidence-Based Strengths', PAGE_MARGIN + 10, swY + 9, { width: halfW - 20 });
      doc.font('Helvetica').fontSize(8.3).fillColor(COLORS.ink).text(sText, PAGE_MARGIN + 10, swY + 24, { width: halfW - 20, lineGap: 2 });

      const rightX = PAGE_MARGIN + halfW + 12;
      doc.roundedRect(rightX, swY, halfW, swH, 6).fill(COLORS.amberBg).strokeColor(COLORS.amberBorder).lineWidth(0.75).stroke();
      doc.font('Helvetica-Bold').fontSize(8.8).fillColor(COLORS.amber).text('Improvement Areas', rightX + 10, swY + 9, { width: halfW - 20 });
      doc.font('Helvetica').fontSize(8.3).fillColor(COLORS.ink).text(wText, rightX + 10, swY + 24, { width: halfW - 20, lineGap: 2 });

      doc.y = swY + swH + 10;

      doc
        .font('Helvetica-Oblique')
        .fontSize(7.6)
        .fillColor(COLORS.muted)
        .text(cleanText(ps.evidenceNote), PAGE_MARGIN, doc.y, { width: contentW });
      doc.y += 14;
    } else {
      const boxY = doc.y;
      doc.roundedRect(PAGE_MARGIN, boxY, contentW, 48, 6).fill(COLORS.amberBg).strokeColor(COLORS.amberBorder).lineWidth(0.75).stroke();
      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor(COLORS.amber)
        .text(`AI Evaluation Status: ${humanizeStatus(rec.aiAnalysisStatus)}`, PAGE_MARGIN + 14, boxY + 11, { width: contentW - 28 });
      doc
        .font('Helvetica')
        .fontSize(8.3)
        .fillColor(COLORS.ink)
        .text(
          rec.lastError
            ? `Weighted performance scores are withheld until processing succeeds. Details: ${cleanText(rec.lastError)}`
            : 'Weighted performance scores are not yet available. No placeholder or estimated scores are included in this report.',
          PAGE_MARGIN + 14,
          boxY + 25,
          { width: contentW - 28 }
        );
      doc.y = boxY + 64;
    }

    // ---------------------------------------------------------------------
    // SECTION 3: QUESTION-BY-QUESTION ANALYSIS
    // ---------------------------------------------------------------------
    ensureSpace(doc, 80);
    drawSectionHeading(
      doc,
      `3. Question-by-Question Analysis (${rec.questionEvaluations.length} evaluated)`,
      'Includes candidate response excerpt, 7-dimension rubric scores, feedback, missing concepts, and answer guidance.'
    );

    if (rec.questionEvaluations.length === 0) {
      doc
        .font('Helvetica')
        .fontSize(8.8)
        .fillColor(COLORS.muted)
        .text('No question-wise evaluations have been generated for this recording yet.', PAGE_MARGIN, doc.y);
      doc.moveDown(1);
    } else {
      for (const q of rec.questionEvaluations) {
        // Measure block height before rendering so cards do not split mid-box across pages
        doc.font('Helvetica').fontSize(8.4);
        const qText = cleanText(q.originalQuestion);
        const tText = cleanText(q.candidateTranscript);
        const fbText = cleanText(q.feedback);
        const mcText = q.missingConcepts.length > 0 ? q.missingConcepts.join(', ') : '';
        const saText = cleanText(q.suggestedAnswer, '');

        const innerW = contentW - 24;
        const hHeader = 22;
        const hQuestion = doc.font('Helvetica-Bold').fontSize(9.2).heightOfString(qText, { width: innerW, lineGap: 1.5 }) + 8;
        const hRubric = 28;
        const hTranscript = doc.font('Helvetica').fontSize(8.2).heightOfString(`Transcript: ${tText}`, { width: innerW - 14, lineGap: 1.5 }) + 14;
        const hFeedback = doc.font('Helvetica').fontSize(8.3).heightOfString(`Evaluation: ${fbText}`, { width: innerW, lineGap: 1.5 }) + 6;
        const hMissing = mcText ? doc.font('Helvetica').fontSize(8.1).heightOfString(`Missing Concepts: ${mcText}`, { width: innerW, lineGap: 1.5 }) + 5 : 0;
        const hSuggested = saText ? doc.font('Helvetica').fontSize(8.1).heightOfString(`Expected Guidance: ${saText}`, { width: innerW, lineGap: 1.5 }) + 5 : 0;
        const cardHeight = hHeader + hQuestion + hRubric + hTranscript + hFeedback + hMissing + hSuggested + 18;

        ensureSpace(doc, Math.min(cardHeight, CONTENT_BOTTOM_Y - PAGE_MARGIN));
        const qy = doc.y;

        // Card container
        doc.roundedRect(PAGE_MARGIN, qy, contentW, cardHeight, 6).fill(COLORS.surface).strokeColor(COLORS.border).lineWidth(0.75).stroke();
        // Top header bar inside card
        doc.roundedRect(PAGE_MARGIN, qy, contentW, hHeader, 6).fill(COLORS.tealLight);
        doc.rect(PAGE_MARGIN, qy + hHeader - 6, contentW, 6).fill(COLORS.tealLight);

        doc
          .font('Helvetica-Bold')
          .fontSize(8)
          .fillColor(COLORS.teal)
          .text(
            `Q${q.questionNumber}  ·  ${cleanText(q.category).toUpperCase()}  ·  ${cleanText(q.difficulty).toUpperCase()}  ·  [${formatDuration(q.startSec)} – ${formatDuration(q.endSec)}]`,
            PAGE_MARGIN + 12,
            qy + 6.5,
            { width: contentW - 100, lineBreak: false }
          );
        doc
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .fillColor(q.totalScore >= 70 ? COLORS.mintDark : COLORS.deepTeal)
          .text(`${Math.round(q.totalScore)}/100`, PAGE_MARGIN + contentW - 86, qy + 5.5, {
            width: 74,
            align: 'right',
            lineBreak: false,
          });

        let curY = qy + hHeader + 8;

        doc
          .font('Helvetica-Bold')
          .fontSize(9.2)
          .fillColor(COLORS.deepTeal)
          .text(qText, PAGE_MARGIN + 12, curY, { width: innerW, lineGap: 1.5 });
        curY += hQuestion;

        // 7-dimension micro-scores strip
        const rubricItems = [
          ['Rel', q.scores.relevance],
          ['Corr', q.scores.correctness],
          ['Und', q.scores.understanding],
          ['Comp', q.scores.completeness],
          ['Prob', q.scores.problemSolving],
          ['Prac', q.scores.practical],
          ['Comm', q.scores.communication],
        ] as const;
        const pillW = (innerW - 6 * 6) / 7;
        rubricItems.forEach(([lbl, val], idx) => {
          const px = PAGE_MARGIN + 12 + idx * (pillW + 6);
          doc.roundedRect(px, curY, pillW, 20, 3).fill(COLORS.white).strokeColor(COLORS.border).lineWidth(0.5).stroke();
          doc
            .font('Helvetica')
            .fontSize(6.4)
            .fillColor(COLORS.muted)
            .text(lbl.toUpperCase(), px + 2, curY + 2.5, { width: pillW - 4, align: 'center', lineBreak: false });
          doc
            .font('Helvetica-Bold')
            .fontSize(7.8)
            .fillColor(COLORS.deepTeal)
            .text(String(Math.round(val)), px + 2, curY + 10, { width: pillW - 4, align: 'center', lineBreak: false });
        });
        curY += hRubric;

        // Transcript excerpt box
        doc.roundedRect(PAGE_MARGIN + 12, curY, innerW, hTranscript - 6, 4).fill(COLORS.white).strokeColor(COLORS.border).lineWidth(0.5).stroke();
        doc
          .font('Helvetica-Bold')
          .fontSize(8.2)
          .fillColor(COLORS.ink)
          .text('Transcript: ', PAGE_MARGIN + 19, curY + 5, { width: innerW - 14, continued: true, lineGap: 1.5 })
          .font('Helvetica')
          .fillColor(COLORS.ink)
          .text(tText, { lineGap: 1.5 });
        curY += hTranscript;

        doc
          .font('Helvetica-Bold')
          .fontSize(8.3)
          .fillColor(COLORS.deepTeal)
          .text('Evaluation: ', PAGE_MARGIN + 12, curY, { width: innerW, continued: true, lineGap: 1.5 })
          .font('Helvetica')
          .fillColor(COLORS.muted)
          .text(fbText, { lineGap: 1.5 });
        curY += hFeedback;

        if (mcText) {
          doc
            .font('Helvetica-Bold')
            .fontSize(8.1)
            .fillColor(COLORS.amber)
            .text('Missing Concepts: ', PAGE_MARGIN + 12, curY, { width: innerW, continued: true, lineGap: 1.5 })
            .font('Helvetica')
            .text(mcText, { lineGap: 1.5 });
          curY += hMissing;
        }

        if (saText) {
          doc
            .font('Helvetica-Bold')
            .fontSize(8.1)
            .fillColor(COLORS.teal)
            .text('Expected Guidance: ', PAGE_MARGIN + 12, curY, { width: innerW, continued: true, lineGap: 1.5 })
            .font('Helvetica')
            .text(saText, { lineGap: 1.5 });
        }

        doc.y = qy + cardHeight + 10;
      }
    }

    // ---------------------------------------------------------------------
    // SECTION 4: FINAL HUMAN HR DECISION (omitted from client packet internal notes)
    // ---------------------------------------------------------------------
    if (!isClient) {
      ensureSpace(doc, 100);
      drawSectionHeading(doc, '4. Final Human HR Decision');

      if (rec.hrReview) {
        const hr = rec.hrReview;
        const dText = cleanText(hr.notes);
        const extraText = hr.additionalEvaluation ? cleanText(hr.additionalEvaluation) : '';
        doc.font('Helvetica').fontSize(8.8);
        const boxH =
          44 +
          doc.heightOfString(dText, { width: contentW - 28, lineGap: 2 }) +
          (extraText ? doc.heightOfString(extraText, { width: contentW - 28, lineGap: 2 }) + 16 : 0);

        ensureSpace(doc, boxH + 12);
        const hy = doc.y;
        doc.roundedRect(PAGE_MARGIN, hy, contentW, boxH, 6).fill(COLORS.mintBg).strokeColor(COLORS.mintBorder).lineWidth(0.75).stroke();

        doc
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .fillColor(COLORS.mintDark)
          .text(`Decision: ${humanizeStatus(hr.decision)}`, PAGE_MARGIN + 14, hy + 11, { width: contentW - 28 });
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor(COLORS.muted)
          .text(`Reviewed by ${cleanText(hr.reviewerName)}  ·  ${formatDate(hr.reviewedAt)}`, PAGE_MARGIN + 14, hy + 24, { width: contentW - 28 });
        doc
          .font('Helvetica')
          .fontSize(8.8)
          .fillColor(COLORS.ink)
          .text(dText, PAGE_MARGIN + 14, hy + 38, { width: contentW - 28, lineGap: 2 });
        if (extraText) {
          doc
            .font('Helvetica-Oblique')
            .fontSize(8.4)
            .fillColor(COLORS.muted)
            .text(`Additional Notes: ${extraText}`, PAGE_MARGIN + 14, doc.y + 6, { width: contentW - 28, lineGap: 2 });
        }
        doc.y = hy + boxH + 16;
      } else {
        const hy = doc.y;
        doc.roundedRect(PAGE_MARGIN, hy, contentW, 40, 6).fill(COLORS.surface).strokeColor(COLORS.border).lineWidth(0.75).stroke();
        doc
          .font('Helvetica-Bold')
          .fontSize(8.8)
          .fillColor(COLORS.deepTeal)
          .text('Pending Human HR Review', PAGE_MARGIN + 14, hy + 10, { width: contentW - 28 });
        doc
          .font('Helvetica')
          .fontSize(8.2)
          .fillColor(COLORS.muted)
          .text('AI analysis is advisory only. A final hiring or client-submission decision has not yet been recorded by HR.', PAGE_MARGIN + 14, hy + 23, { width: contentW - 28 });
        doc.y = hy + 54;
      }
    }

    // ---------------------------------------------------------------------
    // SECTION 5: INTERVIEW TRANSCRIPT
    // ---------------------------------------------------------------------
    if (rec.transcript) {
      ensureSpace(doc, 90);
      const isCorrected = Boolean(rec.transcript.correctedTranscript);
      drawSectionHeading(
        doc,
        `${isClient ? '4' : '5'}. Interview Transcript (${cleanText(rec.transcript.confidenceLabel).toUpperCase()} confidence)`,
        isClient
          ? 'Contact details and personal identifiers have been automatically redacted for external client review.'
          : isCorrected
            ? `Showing HR-corrected transcript updated by ${cleanText(rec.transcript.correctedByName)} on ${formatDate(rec.transcript.correctedAt)}. Original transcript is preserved in system records.`
            : 'Verbatim transcript generated from recorded interview audio.'
      );
      const bodyText = sanitizeForMode(rec.transcript.correctedTranscript || rec.transcript.originalTranscript);
      doc
        .font('Helvetica')
        .fontSize(8.4)
        .fillColor(COLORS.ink)
        .text(bodyText, PAGE_MARGIN, doc.y, {
          width: contentW,
          lineGap: 2.5,
        });
      doc.moveDown(1);
    }

    // ---------------------------------------------------------------------
    // SECTION 6: SESSION TIMELINE & VERIFICATION AUDIT (internal only)
    // ---------------------------------------------------------------------
    if (!isClient && rec.timelineEvents.length > 0) {
      ensureSpace(doc, 80);
      drawSectionHeading(doc, '6. Session Timeline & Integrity Trail');
      for (const ev of rec.timelineEvents.slice(0, 30)) {
        ensureSpace(doc, 18);
        const ey = doc.y;
        doc
          .font('Helvetica-Bold')
          .fontSize(7.8)
          .fillColor(COLORS.teal)
          .text(`[${formatDuration(ev.timestampSec)}]`, PAGE_MARGIN, ey, { width: 46, lineBreak: false });
        doc
          .font('Helvetica')
          .fontSize(8.1)
          .fillColor(COLORS.ink)
          .text(cleanText(ev.label), PAGE_MARGIN + 52, ey, { width: contentW - 180, lineBreak: false, ellipsis: true });
        doc
          .font('Helvetica')
          .fontSize(7.4)
          .fillColor(COLORS.muted)
          .text(formatDate(ev.occurredAt), PAGE_MARGIN + contentW - 122, ey + 0.5, { width: 122, align: 'right', lineBreak: false });
        doc.y = ey + 15;
      }
      doc.moveDown(0.6);
    }

    // Export attestation line
    ensureSpace(doc, 32);
    doc
      .font('Helvetica-Oblique')
      .fontSize(7.5)
      .fillColor(COLORS.muted)
      .text(
        isClient
          ? `Prepared for client review on ${generatedAt}. Direct contact details and internal HR notes are redacted.`
          : `Exported by ${cleanText(generatedBy)} on ${generatedAt}. Recording SHA-256: ${cleanText(rec.sha256Checksum, 'Pending transcoding')}.`,
        PAGE_MARGIN,
        doc.y,
        { width: contentW }
      );

    // ---------------------------------------------------------------------
    // RUNNING FOOTER ON EVERY PAGE (accurate Page X of Y)
    // ---------------------------------------------------------------------
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const footerY = doc.page.height - 34;
      doc
        .moveTo(PAGE_MARGIN, footerY - 6)
        .lineTo(pageWidth - PAGE_MARGIN, footerY - 6)
        .strokeColor(COLORS.border)
        .lineWidth(0.6)
        .stroke();
      doc
        .font('Helvetica')
        .fontSize(7.3)
        .fillColor(COLORS.muted)
        .text(
          `NAKSHATARA AI  ·  Confidential Candidate Interview Report  ·  ID: ${cleanText(rec.id)}`,
          PAGE_MARGIN,
          footerY,
          { width: contentW - 90, lineBreak: false }
        );
      doc
        .font('Helvetica-Bold')
        .fontSize(7.3)
        .fillColor(COLORS.deepTeal)
        .text(`Page ${i + 1} of ${range.count}`, pageWidth - PAGE_MARGIN - 80, footerY, {
          width: 80,
          align: 'right',
          lineBreak: false,
        });
    }

    doc.end();
  });
}
