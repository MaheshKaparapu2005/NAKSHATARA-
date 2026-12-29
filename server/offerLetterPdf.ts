import PDFDocument from 'pdfkit';
import type { Offer } from '../shared/types.ts';

function sanitizeToken(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export function buildSafeOfferPdfFilename(offer: Pick<Offer, 'id' | 'candidateName'>): string {
  const safeName = sanitizeToken(offer.candidateName.toLowerCase()) || 'candidate';
  const safeId = sanitizeToken(offer.id) || 'offer';
  return `nakshatara-offer-${safeName}-${safeId}.pdf`;
}

/**
 * Generates a professionally formatted, branded corporate offer letter PDF
 * including compensation breakdown, offer terms, and an embedded E-Signature Certificate
 * when accepted and signed by the candidate.
 */
export function generateOfferLetterPdf(offer: Offer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      info: {
        Title: `Offer Letter — ${offer.candidateName}`,
        Author: 'NAKSHATARA AI People Operations',
        Subject: `Employment Offer for ${offer.jobTitle}`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err: Error) => reject(err));

    const brandDeep = '#063B47';
    const brandMid = '#0D6472';
    const green = '#1D8F59';
    const muted = '#526872';
    const ink = '#0C232B';
    const border = '#DCE7EE';

    // Branded top header band
    doc.rect(0, 0, doc.page.width, 86).fill(brandDeep);
    doc.rect(0, 86, doc.page.width / 4, 4).fill('#E94B3C');
    doc.rect(doc.page.width / 4, 86, doc.page.width / 4, 4).fill('#2896E6');
    doc.rect(doc.page.width / 2, 86, doc.page.width / 4, 4).fill('#2BB673');
    doc.rect((doc.page.width / 4) * 3, 86, doc.page.width / 4, 4).fill('#F0C43C');

    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(18).text('NAKSHATARA AI', 48, 26);
    doc
      .fillColor('#B8DCE4')
      .font('Helvetica')
      .fontSize(9)
      .text('NAKSHATRA IT SOLUTIONS INDIA PVT. LTD.  ·  FORMAL OFFER OF EMPLOYMENT', 48, 50);

    const statusLabel =
      offer.status === 'accepted'
        ? 'ACCEPTED & E-SIGNED'
        : offer.status === 'released'
        ? 'OFFICIAL OFFER'
        : offer.status.replace(/_/g, ' ').toUpperCase();
    doc
      .fillColor(offer.status === 'accepted' ? '#8BE5B3' : '#F0C43C')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(statusLabel, 48, 34, { width: doc.page.width - 96, align: 'right' });

    doc.y = 112;

    // Metadata grid
    doc.fillColor(muted).font('Helvetica').fontSize(9).text(`Offer ID: ${offer.id}`, 48, doc.y);
    doc.text(`Issued: ${new Date(offer.createdAt).toLocaleDateString('en-IN')}`, 48, doc.y - 11, {
      width: doc.page.width - 96,
      align: 'right',
    });

    doc.moveDown(1);
    doc.fillColor(brandDeep).font('Helvetica-Bold').fontSize(15).text(offer.candidateName, 48, doc.y);
    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(10)
      .text(`${offer.jobTitle}  ·  ${offer.department}  ·  ${offer.location}`);
    doc.moveDown(1);

    // Compensation summary card
    const cardTop = doc.y;
    const cardWidth = doc.page.width - 96;
    doc.roundedRect(48, cardTop, cardWidth, 88, 6).fillAndStroke('#F3F8FB', border);

    const bonusAmt = Math.round((offer.annualCompensation * offer.bonusPercent) / 100);
    const totalTarget = offer.annualCompensation + bonusAmt;

    doc
      .fillColor(brandMid)
      .font('Helvetica-Bold')
      .fontSize(8)
      .text('COMPENSATION SUMMARY', 62, cardTop + 12);

    const colW = (cardWidth - 28) / 3;
    doc.fillColor(muted).font('Helvetica').fontSize(8).text('Annual Fixed CTC', 62, cardTop + 30);
    doc
      .fillColor(brandDeep)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text(`${offer.currency} ${offer.annualCompensation.toLocaleString('en-IN')}`, 62, cardTop + 42);

    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(8)
      .text(`Target Bonus (${offer.bonusPercent}%)`, 62 + colW, cardTop + 30);
    doc
      .fillColor(brandDeep)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text(`${offer.currency} ${bonusAmt.toLocaleString('en-IN')}`, 62 + colW, cardTop + 42);

    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(8)
      .text('Total Target Comp.', 62 + colW * 2, cardTop + 30);
    doc
      .fillColor(green)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text(`${offer.currency} ${totalTarget.toLocaleString('en-IN')}`, 62 + colW * 2, cardTop + 42);

    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(8)
      .text(
        `Joining Date: ${offer.joiningDate}${offer.equityGrant ? `   ·   Equity: ${offer.equityGrant}` : ''}`,
        62,
        cardTop + 66
      );

    doc.y = cardTop + 106;

    // Offer letter body
    const bodyText =
      offer.letterText?.trim() ||
      [
        `Dear ${offer.candidateName},`,
        ``,
        `We are pleased to extend this formal offer of employment for the position of ${offer.jobTitle} in our ${offer.department} team, based in ${offer.location}, starting ${offer.joiningDate}.`,
        ``,
        `Your total annual fixed compensation will be ${offer.currency} ${offer.annualCompensation.toLocaleString('en-IN')}, supplemented by an annual target performance bonus of ${offer.bonusPercent}% (${offer.currency} ${bonusAmt.toLocaleString('en-IN')})${offer.equityGrant ? ` and an equity grant of ${offer.equityGrant}` : ''}.`,
        ``,
        `This offer is contingent upon successful completion of standard background verification and acceptance of company confidentiality and intellectual property policies. Please confirm your acceptance electronically inside the Candidate Portal.`,
        ``,
        `Warm regards,`,
        `${offer.approvedByName || 'People & Talent Acquisition'}`,
        `Nakshatra IT Solutions India Pvt. Ltd.`,
      ].join('\n');

    doc.fillColor(ink).font('Helvetica').fontSize(10).text(bodyText, 48, doc.y, {
      width: cardWidth,
      lineGap: 4,
    });

    doc.moveDown(1.6);

    // E-Signature Certificate box
    const sigTop = Math.min(doc.y, doc.page.height - 175);
    if (offer.status === 'accepted' && offer.signedAt && offer.signedByName) {
      doc.roundedRect(48, sigTop, cardWidth, 108, 6).fillAndStroke('#E8F8F0', '#BCEAD2');
      doc
        .fillColor(green)
        .font('Helvetica-Bold')
        .fontSize(9)
        .text('ELECTRONIC SIGNATURE CERTIFICATE  ·  VERIFIED ACCEPTANCE', 62, sigTop + 12);

      doc
        .fillColor(ink)
        .font('Helvetica')
        .fontSize(9)
        .text(`Signed by: ${offer.signedByName}`, 62, sigTop + 32)
        .text(`Timestamp (UTC): ${new Date(offer.signedAt).toISOString()}`, 62, sigTop + 47)
        .text(`Integrity Hash (SHA-256): ${(offer.signatureHash || 'n/a').slice(0, 48)}…`, 62, sigTop + 62);

      if (offer.signatureDataUrl?.startsWith('data:image/png;base64,')) {
        try {
          const rawB64 = offer.signatureDataUrl.replace(/^data:image\/png;base64,/, '');
          const imgBuf = Buffer.from(rawB64, 'base64');
          if (imgBuf.length > 64 && imgBuf.length < 400_000) {
            doc.image(imgBuf, cardWidth - 110, sigTop + 26, { fit: [140, 56] });
          }
        } catch {
          // ignore malformed optional canvas image
        }
      }
      doc
        .fillColor(muted)
        .font('Helvetica')
        .fontSize(7.5)
        .text(
          'Candidate electronically consented to accept this offer letter. Retain for HR and compliance records.',
          62,
          sigTop + 86
        );
    } else {
      doc.roundedRect(48, sigTop, cardWidth, 72, 6).fillAndStroke('#FFFFFF', border);
      doc
        .fillColor(muted)
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('CANDIDATE ACCEPTANCE & ELECTRONIC SIGNATURE', 62, sigTop + 12);
      doc
        .fillColor(muted)
        .font('Helvetica')
        .fontSize(9)
        .text('Status: Awaiting electronic signature in Candidate Portal.', 62, sigTop + 34);
    }

    // Footer
    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(7.5)
      .text(
        `Confidential Employment Document · Generated by NAKSHATARA AI · Offer Ref ${offer.id}`,
        48,
        doc.page.height - 38,
        { width: cardWidth, align: 'center' }
      );

    doc.end();
  });
}
