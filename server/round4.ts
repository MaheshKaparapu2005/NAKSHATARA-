import PDFDocument from 'pdfkit';
import type {
  Application,
  ApplicationStage,
  BulkImportCandidateRow,
  Candidate,
  HiringVote,
  Interview,
  Job,
  Offer,
  PanelScorecardEntry,
  PanelScorecardRatings,
  PanelScorecardSummary,
  ResumeCoachResult,
  StageSlaAlert,
} from '../shared/types.ts';

export const DEFAULT_STAGE_SLA_DAYS: Partial<Record<ApplicationStage, number>> = {
  new: 2,
  parsed: 2,
  eligibility_review: 3,
  screened: 4,
  shortlisted: 5,
  interview: 7,
  assessment: 5,
  approval: 3,
  offer: 5,
  onboarding: 10,
};

function cleanText(value: unknown, fallback = ''): string {
  if (value === null || value === undefined) return fallback;
  return String(value)
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
}

export function safeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  // Mitigate spreadsheet formula injection on exported CSV cells
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export const DEFAULT_SCORECARD_WEIGHTS: PanelScorecardRatings = {
  technical: 30,
  problemSolving: 20,
  architecture: 20,
  communication: 15,
  roleAlignment: 15,
};

/**
 * Computes a 0-100 weighted scorecard score from 1-5 ratings and percentage weights.
 */
export function computeWeightedScorecardScore(
  ratings: PanelScorecardRatings,
  weights: PanelScorecardRatings = DEFAULT_SCORECARD_WEIGHTS
): number {
  const totalWeight =
    weights.technical +
    weights.problemSolving +
    weights.architecture +
    weights.communication +
    weights.roleAlignment;
  if (totalWeight <= 0) return 0;
  const weightedFive =
    (ratings.technical * weights.technical +
      ratings.problemSolving * weights.problemSolving +
      ratings.architecture * weights.architecture +
      ratings.communication * weights.communication +
      ratings.roleAlignment * weights.roleAlignment) /
    totalWeight;
  return Math.round((weightedFive / 5) * 100);
}

/**
 * Aggregates multi-interviewer panel scorecards into averages, weighted scores, vote counts, and consensus label.
 */
export function aggregatePanelVotes(
  interviewId: string,
  entries: PanelScorecardEntry[],
  weights: PanelScorecardRatings = DEFAULT_SCORECARD_WEIGHTS
): PanelScorecardSummary {
  const voteCounts: Record<HiringVote, number> = {
    strong_hire: 0,
    hire: 0,
    hold: 0,
    no_hire: 0,
  };
  const zeroDims: PanelScorecardRatings = {
    technical: 0,
    problemSolving: 0,
    architecture: 0,
    communication: 0,
    roleAlignment: 0,
  };

  if (entries.length === 0) {
    return {
      interviewId,
      entries: [],
      totalVotes: 0,
      overallAverage: 0,
      weightedAverageScore: 0,
      weightsUsed: { ...weights },
      dimensionAverages: zeroDims,
      voteCounts,
      consensus: 'pending',
    };
  }

  const sums: PanelScorecardRatings = { ...zeroDims };
  let overallSum = 0;
  let weightedSum = 0;

  const enrichedEntries = entries.map((entry) => {
    const weightedScore = computeWeightedScorecardScore(entry.ratings, weights);
    voteCounts[entry.recommendation] = (voteCounts[entry.recommendation] || 0) + 1;
    sums.technical += entry.ratings.technical;
    sums.problemSolving += entry.ratings.problemSolving;
    sums.architecture += entry.ratings.architecture;
    sums.communication += entry.ratings.communication;
    sums.roleAlignment += entry.ratings.roleAlignment;
    overallSum += entry.averageRating;
    weightedSum += weightedScore;
    return { ...entry, weightedScore };
  });

  const count = entries.length;
  const round1 = (n: number) => Number((n / count).toFixed(1));
  const dimensionAverages: PanelScorecardRatings = {
    technical: round1(sums.technical),
    problemSolving: round1(sums.problemSolving),
    architecture: round1(sums.architecture),
    communication: round1(sums.communication),
    roleAlignment: round1(sums.roleAlignment),
  };

  const positive = voteCounts.strong_hire + voteCounts.hire;
  const negative = voteCounts.no_hire;
  const hold = voteCounts.hold;

  let consensus: PanelScorecardSummary['consensus'] = 'split';
  if (positive > 0 && negative === 0 && hold === 0) {
    consensus = 'consensus_hire';
  } else if (negative > 0 && positive === 0 && hold === 0) {
    consensus = 'consensus_no_hire';
  } else if (hold > 0 && positive === 0 && negative === 0) {
    consensus = 'consensus_hold';
  } else if (positive >= Math.ceil(count * 0.67) && negative === 0) {
    consensus = 'consensus_hire';
  } else if (negative >= Math.ceil(count * 0.67) && positive === 0) {
    consensus = 'consensus_no_hire';
  } else {
    consensus = 'split';
  }

  return {
    interviewId,
    entries: enrichedEntries,
    totalVotes: count,
    overallAverage: round1(overallSum),
    weightedAverageScore: Math.round(weightedSum / count),
    weightsUsed: { ...weights },
    dimensionAverages,
    voteCounts,
    consensus,
  };
}

/**
 * Evaluates active applications against stage SLA thresholds to surface overdue and warning items.
 */
export function evaluateStageSlaAlerts(
  applications: Application[],
  candidates: Candidate[],
  customThresholds?: Partial<Record<ApplicationStage, number>>,
  nowMs = Date.now()
): StageSlaAlert[] {
  const thresholds = { ...DEFAULT_STAGE_SLA_DAYS, ...(customThresholds || {}) };
  const candidateEmailById = new Map<string, string>();
  for (const c of candidates) candidateEmailById.set(c.id, c.email);

  const terminalStages = new Set<ApplicationStage>(['hired', 'rejected']);
  const alerts: StageSlaAlert[] = [];

  for (const app of applications) {
    if (terminalStages.has(app.stage)) continue;
    const thresholdDays = thresholds[app.stage];
    if (!thresholdDays || thresholdDays <= 0) continue;

    const updatedMs = new Date(app.updatedAt).getTime();
    if (!Number.isFinite(updatedMs)) continue;
    const daysInStage = Math.max(0, Math.floor((nowMs - updatedMs) / (1000 * 60 * 60 * 24)));

    const isOverdue = daysInStage >= thresholdDays;
    const isWarning = !isOverdue && daysInStage >= Math.max(1, thresholdDays - 1);
    if (!isOverdue && !isWarning) continue;

    const stageLabel = app.stage.replace(/_/g, ' ');
    const suggestedNudge = isOverdue
      ? `Hi ${app.candidateName.split(' ')[0]}, quick update on your ${app.jobTitle} application — our hiring team is finalizing the ${stageLabel} step and will share next steps shortly.`
      : `Friendly reminder: ${app.candidateName} has been in ${stageLabel} for ${daysInStage} day(s) for ${app.jobTitle}.`;

    alerts.push({
      applicationId: app.id,
      candidateId: app.candidateId,
      candidateName: app.candidateName,
      candidateEmail: candidateEmailById.get(app.candidateId) || '',
      jobId: app.jobId,
      jobTitle: app.jobTitle,
      department: app.department,
      stage: app.stage,
      daysInStage,
      thresholdDays,
      severity: isOverdue ? 'overdue' : 'warning',
      suggestedNudge,
      updatedAt: app.updatedAt,
    });
  }

  return alerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'overdue' ? -1 : 1;
    return b.daysInStage - b.thresholdDays - (a.daysInStage - a.thresholdDays);
  });
}

/**
 * Parses a single RFC-4180-compatible CSV line supporting quoted cells and escaped double quotes.
 */
function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Parses bulk candidate CSV text, validates rows, and detects duplicates against existing candidates.
 */
export function parseCandidatesCsv(
  csvText: string,
  existingCandidates: Candidate[],
  maxRows = 250
): BulkImportCandidateRow[] {
  const normalized = cleanText(csvText).replace(/\r/g, '');
  if (!normalized) return [];
  const rawLines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (rawLines.length < 2) return [];

  const headerCells = parseCsvLine(rawLines[0]).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]/g, '')
  );

  const findIdx = (aliases: string[]): number =>
    headerCells.findIndex((h) => aliases.includes(h));

  const nameIdx = findIdx(['name', 'fullname', 'candidatename']);
  const emailIdx = findIdx(['email', 'emailaddress', 'mail']);
  const phoneIdx = findIdx(['phone', 'phonenumber', 'mobile']);
  const locIdx = findIdx(['location', 'city', 'country']);
  const headlineIdx = findIdx(['headline', 'title', 'role', 'currentrole']);
  const sourceIdx = findIdx(['source', 'channel']);
  const expIdx = findIdx(['experience', 'experienceyears', 'totalexperienceyears', 'years']);
  const eduIdx = findIdx(['education', 'educationlevel', 'degree']);
  const skillsIdx = findIdx(['skills', 'skillset', 'technologies']);

  const byEmail = new Map<string, Candidate>();
  for (const c of existingCandidates) {
    byEmail.set(c.email.toLowerCase().trim(), c);
  }
  const seenEmailsInBatch = new Set<string>();

  const rows: BulkImportCandidateRow[] = [];
  const dataLines = rawLines.slice(1, 1 + maxRows);

  dataLines.forEach((line, i) => {
    const cells = parseCsvLine(line);
    const get = (idx: number) => (idx >= 0 && idx < cells.length ? cleanText(cells[idx]) : '');

    const name = get(nameIdx).slice(0, 120);
    const email = get(emailIdx).toLowerCase().slice(0, 200);
    const phone = get(phoneIdx).slice(0, 40);
    const location = (get(locIdx) || 'India').slice(0, 120);
    const headline = (get(headlineIdx) || 'Imported Candidate').slice(0, 160);
    const source = (get(sourceIdx) || 'CSV Import').slice(0, 80);
    const expRaw = Number.parseFloat(get(expIdx));
    const totalExperienceYears = Number.isFinite(expRaw) ? Math.max(0, Math.min(50, expRaw)) : 0;
    const educationLevel = (get(eduIdx) || 'B.Tech / Bachelor').slice(0, 120);
    const skills = Array.from(
      new Set(
        get(skillsIdx)
          .split(/[;|/]/)
          .map((s) => s.trim())
          .filter((s) => s.length >= 2)
      )
    ).slice(0, 25);

    if (!name || name.length < 2) {
      rows.push({
        rowNumber: i + 2,
        name,
        email,
        phone,
        location,
        headline,
        source,
        totalExperienceYears,
        educationLevel,
        skills,
        status: 'invalid',
        reason: 'Missing candidate name',
      });
      return;
    }

    if (!EMAIL_RE.test(email)) {
      rows.push({
        rowNumber: i + 2,
        name,
        email,
        phone,
        location,
        headline,
        source,
        totalExperienceYears,
        educationLevel,
        skills,
        status: 'invalid',
        reason: 'Invalid or missing email address',
      });
      return;
    }

    const existing = byEmail.get(email);
    if (existing) {
      rows.push({
        rowNumber: i + 2,
        name,
        email,
        phone,
        location,
        headline,
        source,
        totalExperienceYears,
        educationLevel,
        skills,
        status: 'duplicate',
        existingCandidateId: existing.id,
        existingCandidateName: existing.name,
        reason: `Matches existing candidate (${existing.name})`,
      });
      return;
    }

    if (seenEmailsInBatch.has(email)) {
      rows.push({
        rowNumber: i + 2,
        name,
        email,
        phone,
        location,
        headline,
        source,
        totalExperienceYears,
        educationLevel,
        skills,
        status: 'duplicate',
        reason: 'Duplicate email repeated inside uploaded CSV',
      });
      return;
    }

    seenEmailsInBatch.add(email);
    rows.push({
      rowNumber: i + 2,
      name,
      email,
      phone,
      location,
      headline,
      source,
      totalExperienceYears,
      educationLevel,
      skills,
      status: 'new',
    });
  });

  return rows;
}

/**
 * Merges incoming CSV candidate fields into an existing candidate record without erasing populated data.
 */
export function mergeCandidateRecord(
  existing: Candidate,
  incoming: BulkImportCandidateRow,
  actorName: string
): Candidate {
  const existingSkillSet = new Set(existing.skills.map((s) => s.toLowerCase()));
  for (const sk of incoming.skills) {
    if (!existingSkillSet.has(sk.toLowerCase())) {
      existing.skills.push(sk);
      existingSkillSet.add(sk.toLowerCase());
    }
  }
  if (!existing.phone && incoming.phone) existing.phone = incoming.phone;
  if ((!existing.location || existing.location === 'India') && incoming.location) {
    existing.location = incoming.location;
  }
  if ((!existing.headline || existing.headline === 'Candidate Profile') && incoming.headline) {
    existing.headline = incoming.headline;
  }
  if (incoming.totalExperienceYears > existing.totalExperienceYears) {
    existing.totalExperienceYears = incoming.totalExperienceYears;
  }
  if (!existing.educationLevel && incoming.educationLevel) {
    existing.educationLevel = incoming.educationLevel;
  }
  existing.internalHrNotes.unshift(
    `[${actorName}] Merged bulk CSV update (source: ${incoming.source}) on ${new Date().toISOString().slice(0, 10)}.`
  );
  return existing;
}

/**
 * Scores a candidate's resume text & skill profile against a target job with actionable tailoring guidance.
 */
export function scoreResumeAgainstJob(input: {
  resumeText: string;
  candidateSkills: string[];
  experienceYears: number;
  job: Pick<Job, 'id' | 'title' | 'requiredSkills' | 'description' | 'experienceMinYears'>;
}): ResumeCoachResult {
  const haystack = `${input.resumeText} ${input.candidateSkills.join(' ')}`.toLowerCase();
  const required = input.job.requiredSkills || [];
  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];

  for (const skill of required) {
    const token = skill.toLowerCase().trim();
    if (!token) continue;
    if (haystack.includes(token)) matchedSkills.push(skill);
    else missingSkills.push(skill);
  }

  const descKeywords = Array.from(
    new Set(
      cleanText(input.job.description)
        .toLowerCase()
        .replace(/[^a-z0-9+#.\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 6)
        .filter((w) => !['strong', 'should', 'within', 'across', 'ability', 'experience', 'working', 'skills', 'build', 'design', 'using', 'years', 'teams', 'system', 'systems'].includes(w))
    )
  ).slice(0, 12);

  const matchedKeywords = descKeywords.filter((kw) => haystack.includes(kw));

  const skillRatio = required.length > 0 ? matchedSkills.length / required.length : 0.7;
  const keywordRatio = descKeywords.length > 0 ? matchedKeywords.length / descKeywords.length : 0.6;
  const expRatio =
    input.job.experienceMinYears > 0
      ? Math.min(1, input.experienceYears / input.job.experienceMinYears)
      : 1;
  const hasMetrics = /\d+%|\$\d+|\d+x|\d+\s*(ms|users|requests|days|hours|engineers)/i.test(input.resumeText);
  const wordCount = cleanText(input.resumeText).split(/\s+/).filter(Boolean).length;

  let score = Math.round(skillRatio * 55 + keywordRatio * 20 + expRatio * 15 + (hasMetrics ? 10 : 0));
  if (wordCount < 40) score = Math.min(score, 62);
  score = Math.max(20, Math.min(99, score));

  const readinessLabel: ResumeCoachResult['readinessLabel'] =
    score >= 80 ? 'Strong Match' : score >= 60 ? 'Competitive' : 'Needs Tailoring';

  const recommendedBullets: string[] = [];
  if (missingSkills.length > 0) {
    const topMissing = missingSkills.slice(0, 3).join(', ');
    recommendedBullets.push(
      `Highlight hands-on experience or side projects using ${topMissing} with measurable outcomes.`
    );
  }
  recommendedBullets.push(
    `Open your top role bullet with impact: "Architected ${matchedSkills[0] || input.job.title} workflow reducing latency/cycle time by 32% for 50k+ users."`
  );
  if (!hasMetrics) {
    recommendedBullets.push(
      'Add quantified results (%, latency reduction, revenue/savings, team size, or delivery speed) to at least 3 experience bullets.'
    );
  }
  if (input.experienceYears < input.job.experienceMinYears) {
    recommendedBullets.push(
      `Bridge the ${input.job.experienceMinYears - input.experienceYears}-year experience gap by emphasizing ownership, production deployments, and technical leadership.`
    );
  }

  const checklist: ResumeCoachResult['checklist'] = [
    {
      id: 'chk-skills',
      label: `Core skill coverage (${matchedSkills.length}/${required.length})`,
      passed: skillRatio >= 0.7,
      tip:
        missingSkills.length > 0
          ? `Add verified evidence for: ${missingSkills.slice(0, 4).join(', ')}`
          : 'Great coverage across all required skills.',
    },
    {
      id: 'chk-metrics',
      label: 'Quantified impact metrics',
      passed: hasMetrics,
      tip: hasMetrics
        ? 'Your resume includes measurable outcomes.'
        : 'Include concrete numbers like %, time saved, scale, or uptime.',
    },
    {
      id: 'chk-length',
      label: 'Sufficient role context (40+ words)',
      passed: wordCount >= 40,
      tip:
        wordCount >= 40
          ? `Healthy summary length (${wordCount} words analyzed).`
          : 'Paste more resume experience text for deeper tailoring analysis.',
    },
    {
      id: 'chk-exp',
      label: `Experience alignment (${input.experienceYears}/${input.job.experienceMinYears} yrs)`,
      passed: input.experienceYears >= input.job.experienceMinYears,
      tip:
        input.experienceYears >= input.job.experienceMinYears
          ? 'Meets or exceeds the target experience range.'
          : 'Emphasize high-scope projects and production ownership.',
    },
  ];

  const summary =
    missingSkills.length === 0
      ? `Strong ATS alignment for ${input.job.title}. Your resume covers all listed core skills — tighten bullets with quantified outcomes before applying.`
      : `Your profile matches ${matchedSkills.length} of ${required.length} required skills for ${input.job.title}. Prioritizing ${missingSkills.slice(0, 3).join(', ')} can raise your match readiness significantly.`;

  return {
    jobId: input.job.id,
    jobTitle: input.job.title,
    atsScore: score,
    readinessLabel,
    matchedSkills,
    missingSkills,
    matchedKeywords,
    recommendedBullets,
    checklist,
    summary,
  };
}

export interface ExecutiveDigestPayload {
  organisationName: string;
  generatedBy: string;
  jobs: Job[];
  candidates: Candidate[];
  applications: Application[];
  interviews: Interview[];
  offers: Offer[];
  slaAlerts: StageSlaAlert[];
}

export function buildExecutiveDigestCsv(data: ExecutiveDigestPayload): string {
  const stageCounts = new Map<string, number>();
  for (const a of data.applications) {
    stageCounts.set(a.stage, (stageCounts.get(a.stage) || 0) + 1);
  }
  const lines: string[] = [
    ['Section', 'Metric / Label', 'Value', 'Notes'].map(safeCsvCell).join(','),
    ['Summary', 'Total Jobs', data.jobs.length, 'Open and historical roles'].map(safeCsvCell).join(','),
    ['Summary', 'Open Jobs', data.jobs.filter((j) => j.status === 'active').length, 'Actively hiring'].map(safeCsvCell).join(','),
    ['Summary', 'Total Candidates', data.candidates.length, 'Unique profiles'].map(safeCsvCell).join(','),
    ['Summary', 'Total Applications', data.applications.length, 'Across all stages'].map(safeCsvCell).join(','),
    ['Summary', 'Interviews Logged', data.interviews.length, `${data.interviews.filter((i) => i.status === 'completed').length} completed`].map(safeCsvCell).join(','),
    ['Summary', 'Offers Issued', data.offers.length, `${data.offers.filter((o) => o.status === 'accepted').length} accepted`].map(safeCsvCell).join(','),
    ['Summary', 'Overdue SLA Alerts', data.slaAlerts.filter((s) => s.severity === 'overdue').length, 'Require recruiter follow-up'].map(safeCsvCell).join(','),
  ];
  for (const [stage, count] of stageCounts.entries()) {
    lines.push(['Funnel Stage', stage, count, 'Current applications'].map(safeCsvCell).join(','));
  }
  for (const s of data.slaAlerts.slice(0, 25)) {
    lines.push(
      ['SLA Alert', `${s.candidateName} (${s.jobTitle})`, `${s.daysInStage}d / ${s.thresholdDays}d`, s.severity.toUpperCase()]
        .map(safeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

/**
 * Generates an executive weekly hiring funnel digest PDF using PDFKit.
 */
export async function buildExecutiveDigestPdfBuffer(data: ExecutiveDigestPayload): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 46 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const deepTeal = '#063B47';
    const midTeal = '#0D6472';
    const mint = '#1D8F59';
    const gold = '#F0C43C';
    const ink = '#0C232B';
    const muted = '#526872';
    const surface = '#F3F8FB';
    const border = '#DCE7EE';

    // Banner
    doc.rect(0, 0, doc.page.width, 108).fill(deepTeal);
    doc.rect(0, 104, doc.page.width, 4).fill('#2BB673');
    doc.fillColor(gold).fontSize(9).font('Helvetica-Bold').text('NAKSHATARA AI · EXECUTIVE WEEKLY DIGEST', 46, 30);
    doc.fillColor('#FFFFFF').fontSize(22).font('Helvetica-Bold').text('Hiring Funnel & SLA Summary', 46, 48);
    doc
      .fillColor('#CFE3EA')
      .fontSize(10)
      .font('Helvetica')
      .text(
        `${cleanText(data.organisationName, 'NAKSHATARA AI')} · Generated by ${cleanText(data.generatedBy, 'HR Leadership')} · ${new Date().toLocaleDateString('en-US', { dateStyle: 'medium' })}`,
        46,
        78
      );

    // KPI Cards
    const openJobs = data.jobs.filter((j) => j.status === 'active').length;
    const completedInterviews = data.interviews.filter((i) => i.status === 'completed').length;
    const acceptedOffers = data.offers.filter((o) => o.status === 'accepted').length;
    const overdueCount = data.slaAlerts.filter((s) => s.severity === 'overdue').length;

    const kpis = [
      { label: 'OPEN ROLES', value: String(openJobs), sub: `${data.jobs.length} total` },
      { label: 'APPLICATIONS', value: String(data.applications.length), sub: `${data.candidates.length} candidates` },
      { label: 'INTERVIEWS', value: String(data.interviews.length), sub: `${completedInterviews} completed` },
      { label: 'OFFERS', value: String(data.offers.length), sub: `${acceptedOffers} accepted` },
      { label: 'SLA OVERDUE', value: String(overdueCount), sub: `${data.slaAlerts.length} total alerts` },
    ];

    const cardW = (doc.page.width - 92 - 32) / 5;
    let x = 46;
    const kpiY = 128;
    for (const k of kpis) {
      doc.roundedRect(x, kpiY, cardW, 64, 6).fillAndStroke(surface, border);
      doc.fillColor(muted).fontSize(7).font('Helvetica-Bold').text(k.label, x + 8, kpiY + 10, { width: cardW - 16 });
      doc.fillColor(k.label === 'SLA OVERDUE' && overdueCount > 0 ? '#C0392B' : deepTeal)
        .fontSize(20)
        .font('Helvetica-Bold')
        .text(k.value, x + 8, kpiY + 23, { width: cardW - 16 });
      doc.fillColor(muted).fontSize(7.5).font('Helvetica').text(k.sub, x + 8, kpiY + 47, { width: cardW - 16 });
      x += cardW + 8;
    }

    // Pipeline Stage Breakdown Bars
    let y = 216;
    doc.fillColor(deepTeal).fontSize(13).font('Helvetica-Bold').text('Pipeline Funnel Breakdown', 46, y);
    y += 22;

    const stageOrder: ApplicationStage[] = [
      'new',
      'screened',
      'shortlisted',
      'interview',
      'assessment',
      'approval',
      'offer',
      'hired',
    ];
    const counts = new Map<ApplicationStage, number>();
    for (const a of data.applications) counts.set(a.stage, (counts.get(a.stage) || 0) + 1);
    const maxCount = Math.max(1, ...Array.from(counts.values()));

    for (const stage of stageOrder) {
      const c = counts.get(stage) || 0;
      const pct = Math.round((c / maxCount) * 100);
      const label = stage.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
      doc.fillColor(ink).fontSize(9.5).font('Helvetica-Bold').text(label, 46, y + 2, { width: 110 });
      doc.roundedRect(160, y + 2, 290, 12, 4).fill('#E3EEF3');
      if (c > 0) {
        doc.roundedRect(160, y + 2, Math.max(8, (pct / 100) * 290), 12, 4).fill(stage === 'hired' ? mint : midTeal);
      }
      doc.fillColor(deepTeal).fontSize(9.5).font('Helvetica-Bold').text(String(c), 462, y + 2, { width: 60, align: 'right' });
      y += 22;
    }

    // Stage SLA Bottlenecks
    y += 14;
    doc.fillColor(deepTeal).fontSize(13).font('Helvetica-Bold').text('Top Stage SLA Alerts', 46, y);
    y += 20;

    if (data.slaAlerts.length === 0) {
      doc.roundedRect(46, y, doc.page.width - 92, 34, 6).fillAndStroke('#E8F8F0', '#BCEAD2');
      doc.fillColor('#146B41').fontSize(9.5).font('Helvetica-Bold').text('All active candidates are progressing within configured stage SLAs.', 60, y + 12);
      y += 48;
    } else {
      for (const alert of data.slaAlerts.slice(0, 7)) {
        if (y > 700) {
          doc.addPage();
          y = 50;
        }
        doc.roundedRect(46, y, doc.page.width - 92, 30, 5).fillAndStroke(
          alert.severity === 'overdue' ? '#FDECEA' : '#FFF8E1',
          alert.severity === 'overdue' ? '#F6C8C3' : '#F0D98A'
        );
        doc
          .fillColor(ink)
          .fontSize(9)
          .font('Helvetica-Bold')
          .text(`${alert.candidateName} — ${alert.jobTitle}`, 56, y + 9, { width: 290 });
        doc
          .fillColor(alert.severity === 'overdue' ? '#C0392B' : '#8A6204')
          .fontSize(8.5)
          .font('Helvetica-Bold')
          .text(
            `${alert.stage.toUpperCase()} · ${alert.daysInStage}d (SLA ${alert.thresholdDays}d)`,
            360,
            y + 9,
            { width: 175, align: 'right' }
          );
        y += 36;
      }
    }

    // Top Open Jobs Snapshot
    if (y > 620) {
      doc.addPage();
      y = 50;
    } else {
      y += 12;
    }
    doc.fillColor(deepTeal).fontSize(13).font('Helvetica-Bold').text('Active Hiring Requisitions', 46, y);
    y += 18;
    const openList = data.jobs.filter((j) => j.status === 'active').slice(0, 6);
    for (const j of openList) {
      const appCount = data.applications.filter((a) => a.jobId === j.id).length;
      doc.fillColor(ink).fontSize(9.5).font('Helvetica-Bold').text(j.title, 46, y, { width: 280 });
      doc.fillColor(muted).fontSize(8.5).font('Helvetica').text(`${j.department} · ${j.location}`, 46, y + 12, { width: 280 });
      doc.fillColor(midTeal).fontSize(9).font('Helvetica-Bold').text(`${appCount} applicant(s)`, 380, y + 4, { width: 165, align: 'right' });
      doc.moveTo(46, y + 27).lineTo(doc.page.width - 46, y + 27).strokeColor(border).lineWidth(0.6).stroke();
      y += 33;
    }

    // Footer
    doc
      .fillColor(muted)
      .fontSize(8)
      .font('Helvetica')
      .text(
        'Confidential internal executive report · Generated by NAKSHATARA AI Hiring Intelligence.',
        46,
        doc.page.height - 38,
        { align: 'center', width: doc.page.width - 92 }
      );

    doc.end();
  });
}
