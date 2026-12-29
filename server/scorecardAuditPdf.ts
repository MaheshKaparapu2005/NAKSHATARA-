import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import type {
  AuditEvent,
  HiringVote,
  Interview,
  PanelScorecardRatings,
  PanelScorecardSummary,
} from '../shared/types.ts';

const AUDIT_SIGNING_SECRET =
  process.env.AUDIT_SIGNING_SECRET ||
  process.env.RECORDING_SIGNING_SECRET ||
  crypto.randomBytes(32).toString('hex');

const VOTE_LABEL: Record<HiringVote, string> = {
  strong_hire: 'Strong Hire',
  hire: 'Hire',
  hold: 'Hold',
  no_hire: 'No Hire',
};

const VOTE_COLOR: Record<HiringVote, { bg: string; border: string; text: string }> = {
  strong_hire: { bg: '#E8F8F0', border: '#BCEAD2', text: '#146B41' },
  hire: { bg: '#E7F3F8', border: '#CFE3EA', text: '#0D6472' },
  hold: { bg: '#FFF8E1', border: '#F0D98A', text: '#8A6204' },
  no_hire: { bg: '#FDECEA', border: '#F6C8C3', text: '#B42318' },
};

const CONSENSUS_LABEL: Record<PanelScorecardSummary['consensus'], string> = {
  consensus_hire: 'Consensus: Hire',
  consensus_hold: 'Consensus: Hold',
  consensus_no_hire: 'Consensus: No Hire',
  split: 'Split Panel — Calibration Required',
  pending: 'Awaiting Panel Votes',
};

const DIMENSIONS: Array<{ key: keyof PanelScorecardRatings; label: string }> = [
  { key: 'technical', label: 'Technical Depth' },
  { key: 'problemSolving', label: 'Problem Solving' },
  { key: 'architecture', label: 'System Design' },
  { key: 'communication', label: 'Communication' },
  { key: 'roleAlignment', label: 'Role Alignment' },
];

export interface ScorecardAuditSigner {
  id: string;
  name: string;
  portal: string;
  title?: string;
}

export interface SignedScorecardAuditInput {
  organisationName: string;
  interview: Interview;
  summary: PanelScorecardSummary;
  weights: PanelScorecardRatings;
  auditEvents: AuditEvent[];
  signer: ScorecardAuditSigner;
  signedAt?: string;
  certificateId?: string;
}

export interface SignedScorecardAuditResult {
  buffer: Buffer;
  certificateId: string;
  algorithm: 'HMAC-SHA256';
  contentSha256: string;
  signature: string;
  signedAt: string;
  filename: string;
}

function cleanText(value: unknown, fallback = ''): string {
  if (value === null || value === undefined) return fallback;
  return String(value)
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
}

function sanitizeToken(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export function buildSafeScorecardAuditFilename(
  interview: Pick<Interview, 'id' | 'candidateName'>
): string {
  const safeName = sanitizeToken(interview.candidateName.toLowerCase()) || 'candidate';
  const safeId = sanitizeToken(interview.id) || 'interview';
  return `nakshatara-scorecard-audit-${safeName}-${safeId}.pdf`;
}

export function buildCanonicalScorecardPayload(input: {
  certificateId: string;
  signedAt: string;
  organisationName: string;
  interview: Interview;
  summary: PanelScorecardSummary;
  weights: PanelScorecardRatings;
  signer: ScorecardAuditSigner;
}): string {
  const canonical = {
    version: '1.0',
    certificateId: input.certificateId,
    signedAt: input.signedAt,
    organisationName: cleanText(input.organisationName, 'NAKSHATARA AI'),
    signer: {
      id: input.signer.id,
      name: cleanText(input.signer.name),
      portal: input.signer.portal,
    },
    interview: {
      id: input.interview.id,
      candidateId: input.interview.candidateId,
      candidateName: cleanText(input.interview.candidateName),
      jobId: input.interview.jobId,
      jobTitle: cleanText(input.interview.jobTitle),
      round: cleanText(input.interview.round),
      scheduledDate: input.interview.scheduledDate,
      status: input.interview.status,
    },
    weights: {
      technical: input.weights.technical,
      problemSolving: input.weights.problemSolving,
      architecture: input.weights.architecture,
      communication: input.weights.communication,
      roleAlignment: input.weights.roleAlignment,
    },
    consensus: input.summary.consensus,
    totalVotes: input.summary.totalVotes,
    overallAverage: input.summary.overallAverage,
    weightedAverageScore: input.summary.weightedAverageScore ?? 0,
    voteCounts: {
      strong_hire: input.summary.voteCounts.strong_hire,
      hire: input.summary.voteCounts.hire,
      hold: input.summary.voteCounts.hold,
      no_hire: input.summary.voteCounts.no_hire,
    },
    entries: input.summary.entries
      .map((e) => ({
        id: e.id,
        interviewerId: e.interviewerId,
        interviewerName: cleanText(e.interviewerName),
        interviewerTitle: cleanText(e.interviewerTitle),
        ratings: {
          technical: e.ratings.technical,
          problemSolving: e.ratings.problemSolving,
          architecture: e.ratings.architecture,
          communication: e.ratings.communication,
          roleAlignment: e.ratings.roleAlignment,
        },
        averageRating: e.averageRating,
        weightedScore: e.weightedScore ?? 0,
        recommendation: e.recommendation,
        strengths: cleanText(e.strengths),
        concerns: cleanText(e.concerns),
        submittedAt: e.submittedAt,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
  return JSON.stringify(canonical);
}

export function signScorecardAuditDigest(canonicalPayload: string): {
  contentSha256: string;
  signature: string;
} {
  const contentSha256 = crypto.createHash('sha256').update(canonicalPayload, 'utf8').digest('hex');
  const signature = crypto
    .createHmac('sha256', AUDIT_SIGNING_SECRET)
    .update(contentSha256, 'utf8')
    .digest('hex');
  return { contentSha256, signature };
}

export function verifyScorecardAuditSignature(contentSha256: string, signature: string): boolean {
  if (!contentSha256 || !signature) return false;
  const expected = crypto
    .createHmac('sha256', AUDIT_SIGNING_SECRET)
    .update(contentSha256, 'utf8')
    .digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(signature, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Generates a tamper-evident, HMAC-SHA256 signed audit PDF report capturing
 * collaborative multi-interviewer scorecards, rubric weights, hiring votes,
 * consensus calibration, related governance events, and a verification certificate.
 */
export async function generateSignedScorecardAuditPdf(
  input: SignedScorecardAuditInput
): Promise<SignedScorecardAuditResult> {
  const signedAt = input.signedAt || new Date().toISOString();
  const certificateId =
    input.certificateId ||
    `AUD-SC-${signedAt.slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const canonicalPayload = buildCanonicalScorecardPayload({
    certificateId,
    signedAt,
    organisationName: input.organisationName,
    interview: input.interview,
    summary: input.summary,
    weights: input.weights,
    signer: input.signer,
  });
  const { contentSha256, signature } = signScorecardAuditDigest(canonicalPayload);
  const filename = buildSafeScorecardAuditFilename(input.interview);

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 44,
      bufferPages: true,
      info: {
        Title: `Signed Scorecard Audit — ${cleanText(input.interview.candidateName)}`,
        Author: cleanText(input.organisationName, 'NAKSHATARA AI'),
        Subject: `Panel Scorecard & Hiring Vote Audit (${certificateId})`,
        Keywords: `audit,scorecard,signed,HMAC-SHA256,${certificateId}`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width;
    const pageH = doc.page.height;
    const margin = 44;
    const contentW = pageW - margin * 2;

    const brandDeep = '#063B47';
    const brandMid = '#0D6472';
    const green = '#146B41';
    const greenFill = '#E8F8F0';
    const greenBorder = '#BCEAD2';
    const gold = '#F0C43C';
    const ink = '#0C232B';
    const muted = '#526872';
    const surface = '#F3F8FB';
    const border = '#DCE7EE';

    const ensureSpace = (needed: number) => {
      if (doc.y + needed > pageH - 64) {
        doc.addPage();
        doc.y = 48;
      }
    };

    // ─── Branded Corporate Header Band ───
    doc.rect(0, 0, pageW, 92).fill(brandDeep);
    doc.rect(0, 92, pageW / 4, 4).fill('#E94B3C');
    doc.rect(pageW / 4, 92, pageW / 4, 4).fill('#2896E6');
    doc.rect(pageW / 2, 92, pageW / 4, 4).fill('#2BB673');
    doc.rect((pageW / 4) * 3, 92, pageW / 4, 4).fill('#F0C43C');

    doc
      .fillColor(gold)
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text(`${cleanText(input.organisationName, 'NAKSHATARA AI').toUpperCase()}  ·  GOVERNANCE AUDIT RECORD`, margin, 22);
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(19)
      .text('Panel Scorecard & Hiring Vote Audit', margin, 38);
    doc
      .fillColor('#CFE3EA')
      .font('Helvetica')
      .fontSize(9)
      .text(`Certificate ID: ${certificateId}  ·  Signed ${new Date(signedAt).toUTCString()}`, margin, 66);

    // Signed pill badge on right
    doc.roundedRect(pageW - margin - 134, 30, 134, 24, 4).fill('#1D8F59');
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(8)
      .text('DIGITALLY SIGNED PDF', pageW - margin - 134, 38, {
        width: 134,
        align: 'center',
      });

    doc.y = 114;

    // ─── Candidate & Interview Metadata Grid ───
    doc.roundedRect(margin, doc.y, contentW, 74, 6).fillAndStroke(surface, border);
    const metaY = doc.y + 11;
    const colW = (contentW - 28) / 3;

    const drawMeta = (label: string, value: string, x: number, y: number, w = colW) => {
      doc.fillColor(muted).font('Helvetica-Bold').fontSize(7).text(label.toUpperCase(), x, y, { width: w });
      doc.fillColor(ink).font('Helvetica-Bold').fontSize(9.5).text(value, x, y + 10, { width: w, ellipsis: true });
    };

    drawMeta('Candidate', cleanText(input.interview.candidateName, 'Candidate'), margin + 14, metaY);
    drawMeta('Job Title', cleanText(input.interview.jobTitle, 'Role'), margin + 14 + colW, metaY);
    drawMeta('Interview Round', cleanText(input.interview.round, 'Panel Round'), margin + 14 + colW * 2, metaY);

    drawMeta('Interview ID', input.interview.id, margin + 14, metaY + 32);
    drawMeta('Scheduled Date', cleanText(input.interview.scheduledDate, '—'), margin + 14 + colW, metaY + 32);
    drawMeta(
      'Exported & Signed By',
      `${cleanText(input.signer.name)} (${input.signer.portal.toUpperCase()})`,
      margin + 14 + colW * 2,
      metaY + 32
    );

    doc.y += 90;

    // ─── Consensus & Weighted Score Strip ───
    doc.fillColor(brandDeep).font('Helvetica-Bold').fontSize(12).text('Consensus & Vote Summary', margin, doc.y);
    doc.moveDown(0.45);

    const summaryY = doc.y;
    const weightedBoxW = 160;
    doc.roundedRect(margin, summaryY, weightedBoxW, 56, 6).fillAndStroke('#E7F3F8', '#CFE3EA');
    doc.fillColor(brandMid).font('Helvetica-Bold').fontSize(7.5).text('WEIGHTED PANEL SCORE', margin + 12, summaryY + 9);
    doc
      .fillColor(brandDeep)
      .font('Helvetica-Bold')
      .fontSize(21)
      .text(
        input.summary.totalVotes > 0 ? `${input.summary.weightedAverageScore ?? 0}/100` : '—',
        margin + 12,
        summaryY + 21
      );
    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(8)
      .text(
        `Avg: ${input.summary.totalVotes > 0 ? `${input.summary.overallAverage}/5` : '—'} · ${CONSENSUS_LABEL[input.summary.consensus]}`,
        margin + 12,
        summaryY + 43,
        { width: weightedBoxW - 18, ellipsis: true }
      );

    const voteBoxGap = 8;
    const voteBoxW = (contentW - weightedBoxW - voteBoxGap * 4) / 4;
    let vx = margin + weightedBoxW + voteBoxGap;
    for (const v of ['strong_hire', 'hire', 'hold', 'no_hire'] as HiringVote[]) {
      const style = VOTE_COLOR[v];
      doc.roundedRect(vx, summaryY, voteBoxW, 56, 6).fillAndStroke(style.bg, style.border);
      doc
        .fillColor(style.text)
        .font('Helvetica-Bold')
        .fontSize(20)
        .text(String(input.summary.voteCounts[v] || 0), vx, summaryY + 12, { width: voteBoxW, align: 'center' });
      doc
        .fillColor(style.text)
        .font('Helvetica-Bold')
        .fontSize(7)
        .text(VOTE_LABEL[v].toUpperCase(), vx, summaryY + 38, { width: voteBoxW, align: 'center' });
      vx += voteBoxW + voteBoxGap;
    }

    doc.y = summaryY + 72;

    // ─── Weighted Rubric & Dimension Averages ───
    doc.fillColor(brandDeep).font('Helvetica-Bold').fontSize(12).text('Weighted Rubric & Dimension Averages', margin, doc.y);
    doc.moveDown(0.45);

    const barMaxW = 220;
    for (const d of DIMENSIONS) {
      const avg = input.summary.dimensionAverages[d.key] || 0;
      const weight = input.weights[d.key] || 0;
      const rowY = doc.y;
      doc.fillColor(ink).font('Helvetica-Bold').fontSize(9).text(d.label, margin, rowY + 1, { width: 130 });
      doc.fillColor(muted).font('Helvetica').fontSize(8.5).text(`Weight: ${weight}%`, margin + 132, rowY + 1, { width: 70 });

      doc.roundedRect(margin + 210, rowY + 2, barMaxW, 9, 4).fill('#E3EEF3');
      if (avg > 0) {
        doc.roundedRect(margin + 210, rowY + 2, Math.max(8, (avg / 5) * barMaxW), 9, 4).fill(brandMid);
      }
      doc
        .fillColor(brandDeep)
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(input.summary.totalVotes > 0 ? `${avg}/5.0` : '—', margin + 440, rowY + 1, {
          width: contentW - 440,
          align: 'right',
        });
      doc.y = rowY + 19;
    }

    doc.moveDown(0.8);

    // ─── Individual Interviewer Scorecards & Hiring Votes ───
    ensureSpace(80);
    doc
      .fillColor(brandDeep)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text(`Individual Interviewer Scorecards (${input.summary.entries.length})`, margin, doc.y);
    doc.moveDown(0.45);

    if (input.summary.entries.length === 0) {
      doc.roundedRect(margin, doc.y, contentW, 38, 6).fillAndStroke(surface, border);
      doc
        .fillColor(muted)
        .font('Helvetica')
        .fontSize(9)
        .text('No independent interviewer scorecards had been submitted at the time this audit report was signed.', margin + 14, doc.y + 13);
      doc.y += 50;
    } else {
      // Compact Summary Matrix Table Header
      const tCols = {
        name: margin + 8,
        tech: margin + 150,
        prob: margin + 186,
        arch: margin + 222,
        comm: margin + 258,
        fit: margin + 294,
        weighted: margin + 336,
        vote: margin + 408,
      };
      const drawTableHeader = () => {
        const hy = doc.y;
        doc.rect(margin, hy, contentW, 22).fill(brandDeep);
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
        doc.text('INTERVIEWER', tCols.name, hy + 7, { width: 138 });
        doc.text('TECH', tCols.tech, hy + 7, { width: 32, align: 'center' });
        doc.text('PROB', tCols.prob, hy + 7, { width: 32, align: 'center' });
        doc.text('ARCH', tCols.arch, hy + 7, { width: 32, align: 'center' });
        doc.text('COMM', tCols.comm, hy + 7, { width: 32, align: 'center' });
        doc.text('FIT', tCols.fit, hy + 7, { width: 32, align: 'center' });
        doc.text('WEIGHTED', tCols.weighted, hy + 7, { width: 62, align: 'right' });
        doc.text('HIRING VOTE', tCols.vote, hy + 7, { width: contentW - (tCols.vote - margin) - 8, align: 'right' });
        doc.y = hy + 22;
      };

      drawTableHeader();

      for (let i = 0; i < input.summary.entries.length; i += 1) {
        const e = input.summary.entries[i];
        ensureSpace(28);
        const ry = doc.y;
        if (i % 2 === 1) {
          doc.rect(margin, ry, contentW, 24).fill('#F8FBFD');
        }
        doc.fillColor(ink).font('Helvetica-Bold').fontSize(8.5).text(cleanText(e.interviewerName), tCols.name, ry + 7, { width: 138, ellipsis: true });
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor(brandDeep);
        doc.text(String(e.ratings.technical), tCols.tech, ry + 7, { width: 32, align: 'center' });
        doc.text(String(e.ratings.problemSolving), tCols.prob, ry + 7, { width: 32, align: 'center' });
        doc.text(String(e.ratings.architecture), tCols.arch, ry + 7, { width: 32, align: 'center' });
        doc.text(String(e.ratings.communication), tCols.comm, ry + 7, { width: 32, align: 'center' });
        doc.text(String(e.ratings.roleAlignment), tCols.fit, ry + 7, { width: 32, align: 'center' });
        doc.fillColor(brandMid).text(`${e.weightedScore ?? 0}/100`, tCols.weighted, ry + 7, { width: 62, align: 'right' });
        doc
          .fillColor(VOTE_COLOR[e.recommendation].text)
          .text(VOTE_LABEL[e.recommendation].toUpperCase(), tCols.vote, ry + 7, {
            width: contentW - (tCols.vote - margin) - 8,
            align: 'right',
          });
        doc.moveTo(margin, ry + 24).lineTo(margin + contentW, ry + 24).strokeColor(border).lineWidth(0.5).stroke();
        doc.y = ry + 24;
      }

      doc.moveDown(0.8);

      // Detailed Evidence Cards per Interviewer
      for (const e of input.summary.entries) {
        const strengthsText = cleanText(e.strengths, '—');
        const concernsText = cleanText(e.concerns);
        const sH = doc.heightOfString(`Strengths: ${strengthsText}`, { width: contentW - 28, lineGap: 1.5 });
        const cH = concernsText
          ? doc.heightOfString(`Concerns: ${concernsText}`, { width: contentW - 28, lineGap: 1.5 })
          : 0;
        const cardH = Math.max(58, 36 + sH + (concernsText ? cH + 6 : 0) + 12);

        ensureSpace(cardH + 10);
        const cy = doc.y;
        doc.roundedRect(margin, cy, contentW, cardH, 6).fillAndStroke('#FFFFFF', border);

        const vStyle = VOTE_COLOR[e.recommendation];
        doc.fillColor(brandDeep).font('Helvetica-Bold').fontSize(9.5).text(cleanText(e.interviewerName), margin + 12, cy + 10, { width: 280 });
        doc
          .fillColor(muted)
          .font('Helvetica')
          .fontSize(7.5)
          .text(
            `${cleanText(e.interviewerTitle, 'Panelist')}  ·  Submitted ${new Date(e.submittedAt).toUTCString()}`,
            margin + 12,
            cy + 22,
            { width: 320 }
          );

        doc.roundedRect(margin + contentW - 150, cy + 10, 82, 18, 4).fillAndStroke(vStyle.bg, vStyle.border);
        doc
          .fillColor(vStyle.text)
          .font('Helvetica-Bold')
          .fontSize(7)
          .text(VOTE_LABEL[e.recommendation].toUpperCase(), margin + contentW - 150, cy + 15.5, {
            width: 82,
            align: 'center',
          });
        doc
          .fillColor(brandMid)
          .font('Helvetica-Bold')
          .fontSize(9)
          .text(`${e.weightedScore ?? 0}/100`, margin + contentW - 62, cy + 14, { width: 50, align: 'right' });

        let textY = cy + 38;
        doc.font('Helvetica-Bold').fontSize(8).fillColor(green).text('Strengths: ', margin + 12, textY, { continued: true, width: contentW - 24 });
        doc.font('Helvetica').fillColor(ink).text(strengthsText, { width: contentW - 24, lineGap: 1.5 });
        textY = doc.y + 4;

        if (concernsText) {
          doc.font('Helvetica-Bold').fontSize(8).fillColor('#8A6204').text('Concerns / Follow-ups: ', margin + 12, textY, { continued: true, width: contentW - 24 });
          doc.font('Helvetica').fillColor(ink).text(concernsText, { width: contentW - 24, lineGap: 1.5 });
        }

        doc.y = cy + cardH + 8;
      }
    }

    // ─── Governance Audit Trail ───
    const relatedEvents = input.auditEvents.slice(0, 10);
    ensureSpace(80);
    doc.moveDown(0.5);
    doc.fillColor(brandDeep).font('Helvetica-Bold').fontSize(12).text('Related Governance Audit Trail', margin, doc.y);
    doc.moveDown(0.4);

    if (relatedEvents.length === 0) {
      doc
        .fillColor(muted)
        .font('Helvetica')
        .fontSize(8.5)
        .text('No prior governance events logged for this interview ID before this export.', margin, doc.y);
      doc.moveDown(0.8);
    } else {
      for (const ev of relatedEvents) {
        ensureSpace(26);
        const ey = doc.y;
        doc
          .fillColor(muted)
          .font('Helvetica')
          .fontSize(7.5)
          .text(new Date(ev.timestamp).toISOString().replace('T', ' ').slice(0, 19) + ' UTC', margin, ey, { width: 108 });
        doc
          .fillColor(brandDeep)
          .font('Helvetica-Bold')
          .fontSize(7.5)
          .text(cleanText(ev.actorName), margin + 112, ey, { width: 100, ellipsis: true });
        doc
          .fillColor(ink)
          .font('Helvetica')
          .fontSize(7.5)
          .text(`${ev.action}: ${cleanText(ev.reason)}`, margin + 216, ey, { width: contentW - 216 });
        const lineH = Math.max(
          13,
          doc.heightOfString(`${ev.action}: ${cleanText(ev.reason)}`, { width: contentW - 216 })
        );
        doc.moveTo(margin, ey + lineH + 3).lineTo(margin + contentW, ey + lineH + 3).strokeColor(border).lineWidth(0.4).stroke();
        doc.y = ey + lineH + 6;
      }
      doc.moveDown(0.5);
    }

    // ─── Cryptographic Signature & Verification Certificate ───
    ensureSpace(148);
    doc.moveDown(0.4);
    const certY = doc.y;
    const certH = 132;
    doc.roundedRect(margin, certY, contentW, certH, 8).fillAndStroke(greenFill, greenBorder);
    doc.roundedRect(margin, certY, contentW, 24, 8).fill('#146B41');
    // Square bottom corners of header strip
    doc.rect(margin, certY + 14, contentW, 10).fill('#146B41');

    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text('TAMPER-EVIDENT DIGITAL SIGNATURE & INTEGRITY CERTIFICATE', margin + 14, certY + 8);
    doc
      .fillColor('#BCEAD2')
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text('ALGORITHM: HMAC-SHA256', margin, certY + 8, { width: contentW - 14, align: 'right' });

    const cy = certY + 34;
    doc.fillColor(green).font('Helvetica-Bold').fontSize(7.5).text('CERTIFICATE ID', margin + 14, cy);
    doc.fillColor(ink).font('Courier-Bold').fontSize(8.5).text(certificateId, margin + 14, cy + 10);

    doc.fillColor(green).font('Helvetica-Bold').fontSize(7.5).text('SIGNED TIMESTAMP (UTC)', margin + 190, cy);
    doc.fillColor(ink).font('Courier').fontSize(8.5).text(signedAt, margin + 190, cy + 10);

    doc.fillColor(green).font('Helvetica-Bold').fontSize(7.5).text('SIGNING OFFICER', margin + 368, cy);
    doc.fillColor(ink).font('Helvetica-Bold').fontSize(8.5).text(cleanText(input.signer.name), margin + 368, cy + 10, { width: contentW - 382, ellipsis: true });

    doc.fillColor(green).font('Helvetica-Bold').fontSize(7.5).text('CANONICAL SCORECARD DIGEST (SHA-256)', margin + 14, cy + 30);
    doc
      .fillColor(ink)
      .font('Courier')
      .fontSize(7.5)
      .text(contentSha256, margin + 14, cy + 40, { width: contentW - 28 });

    doc.fillColor(green).font('Helvetica-Bold').fontSize(7.5).text('DIGITAL SIGNATURE (HMAC-SHA256)', margin + 14, cy + 58);
    doc
      .fillColor(ink)
      .font('Courier')
      .fontSize(7.5)
      .text(signature, margin + 14, cy + 68, { width: contentW - 28 });

    doc
      .fillColor('#2E5A44')
      .font('Helvetica')
      .fontSize(7.2)
      .text(
        'This signature attests to the exact ratings, weights, hiring votes, and evidence summaries recorded above at the UTC timestamp shown. Any alteration invalidates the SHA-256 digest and HMAC signature.',
        margin + 14,
        cy + 83,
        { width: contentW - 28 }
      );

    // ─── Page Footers ───
    const range = doc.bufferedPageRange();
    for (let p = 0; p < range.count; p += 1) {
      doc.switchToPage(range.start + p);
      doc
        .fillColor(muted)
        .font('Helvetica')
        .fontSize(7.5)
        .text(
          `Confidential Hiring Committee Audit Record  ·  ${certificateId}  ·  Page ${p + 1} of ${range.count}`,
          margin,
          pageH - 30,
          { width: contentW, align: 'center', lineBreak: false }
        );
    }

    doc.end();
  });

  return {
    buffer,
    certificateId,
    algorithm: 'HMAC-SHA256',
    contentSha256,
    signature,
    signedAt,
    filename,
  };
}
