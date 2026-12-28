import { GoogleGenAI } from '@google/genai';
import type {
  Candidate,
  EmotionLabel,
  EmotionSnapshot,
  Job,
  MatchingResult,
  MockInterviewFeedbackReport,
  MockInterviewSession,
} from '../shared/types.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getAudioGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export async function generateJobDescriptionDraft(input: {
  title: string;
  department: string;
  location: string;
  employmentType: string;
  experienceMinYears: number;
  experienceMaxYears: number;
  educationLevel: string;
  skills: string[];
  responsibilities: string[];
}) {
  const ai = getGeminiClient();
  const prompt = [
    `Draft a structured, bias-free enterprise job specification for NAKSHATARA AI.`,
    `Role Title: ${input.title}`,
    `Department: ${input.department}`,
    `Location: ${input.location} (${input.employmentType})`,
    `Experience: ${input.experienceMinYears}-${input.experienceMaxYears} years`,
    `Education: ${input.educationLevel || 'Not specified'}`,
    `Current skills: ${input.skills.join(', ') || 'None specified'}`,
    `Current responsibilities: ${input.responsibilities.join('; ') || 'None specified'}`,
    `Avoid age, gender, marital status, nationality, or religion language.`,
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are an enterprise talent acquisition architect. Return concise, practical, legally neutral hiring content as strict JSON matching the requested schema.',
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          description: { type: 'string' },
          suggestedSkills: { type: 'array', items: { type: 'string' } },
          missingInfoFlags: { type: 'array', items: { type: 'string' } },
          evaluationCriteria: { type: 'array', items: { type: 'string' } },
          screeningQuestions: { type: 'array', items: { type: 'string' } },
          interviewQuestions: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'description',
          'suggestedSkills',
          'missingInfoFlags',
          'evaluationCriteria',
          'screeningQuestions',
          'interviewQuestions',
        ],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('Empty response received from Gemini while generating job description.');
  }
  return JSON.parse(raw) as {
    description: string;
    suggestedSkills: string[];
    missingInfoFlags: string[];
    evaluationCriteria: string[];
    screeningQuestions: string[];
    interviewQuestions: string[];
  };
}

export async function summarizeDeterministicMatch(job: Job, match: MatchingResult): Promise<string> {
  const ai = getGeminiClient();
  const prompt = [
    `Summarize the following already-computed deterministic matching evidence in 3 clear, neutral sentences for an HR reviewer.`,
    `Do NOT invent, alter, or recalculate any numeric scores. Do NOT mention or infer age, gender, religion, ethnicity, nationality, or marital status.`,
    `Job: ${job.title} (${job.department})`,
    `Computed Match Percentage (locked): ${match.matchPercentage}%`,
    `Skills Alignment: ${match.skillsAlignment}% | Experience Alignment: ${match.experienceAlignment}% | Education Alignment: ${match.educationAlignment}%`,
    `Eligibility Status: ${match.eligibilityStatus} | Confidence: ${match.confidence}`,
    `Rule Evidence:\n${match.ruleResults.map((r) => `- ${r.label}: ${r.score}/${r.maxScore} (${r.evidenceSnippet})`).join('\n')}`,
    `Missing Requirements: ${match.missingRequirements.join('; ') || 'None'}`,
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are an objective recruitment evidence summarizer. You strictly narrate the deterministic rule evidence provided and remind reviewers that HR makes the final decision.',
    input: prompt,
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Empty summary returned by Gemini.');
  }
  return text;
}

export async function parseResumeWithGemini(fileName: string, rawText: string) {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'Extract structured resume facts strictly from the provided text. Never fabricate missing facts or extract age, gender, religion, ethnicity, nationality, or marital status. List missing fields and warnings honestly.',
    input: `File: ${fileName}\n\nResume Text:\n${rawText.slice(0, 12000)}`,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          email: { type: 'string' },
          phone: { type: 'string' },
          location: { type: 'string' },
          totalExperienceYears: { type: 'number' },
          educationLevel: { type: 'string' },
          skills: { type: 'array', items: { type: 'string' } },
          certifications: { type: 'array', items: { type: 'string' } },
          missingFields: { type: 'array', items: { type: 'string' } },
          parsingWarnings: { type: 'array', items: { type: 'string' } },
          evidenceLines: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                field: { type: 'string' },
                snippet: { type: 'string' },
                confidence: { type: 'number' },
              },
              required: ['field', 'snippet', 'confidence'],
            },
          },
        },
        required: ['skills', 'certifications', 'missingFields', 'parsingWarnings', 'evidenceLines'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty response received during resume parsing.');
  return JSON.parse(raw);
}

export interface CandidateAssistantContext {
  applications: {
    jobTitle: string;
    department: string;
    publicStatus: string;
    updatedAt: string;
  }[];
  interviews: {
    jobTitle: string;
    round: string;
    scheduledDate: string;
    scheduledTime: string;
    durationMinutes: number;
    mode: string;
    meetingLink?: string;
    status: string;
  }[];
  assessments: {
    title: string;
    jobTitle: string;
    dueDate: string;
    status: string;
  }[];
  offers: {
    jobTitle: string;
    status: string;
    joiningDate: string;
    location: string;
  }[];
  history?: { role: 'user' | 'assistant'; text: string }[];
}

export interface CandidateAssistantResult {
  answer: string;
  intent: 'status_check' | 'interview_schedule' | 'faq' | 'prep_tips' | 'job_discovery' | 'general';
  suggestedActions: { label: string; path: string }[];
  quickReplies: string[];
}

const VALID_CANDIDATE_PATHS = new Set([
  '/candidate',
  '/candidate/profile',
  '/candidate/jobs',
  '/candidate/applications',
  '/candidate/interviews',
  '/candidate/mock-interview',
  '/candidate/roadmap',
  '/candidate/assessments',
  '/candidate/offers',
  '/candidate/messages',
]);

export async function runCandidateCareerAssistant(
  question: string,
  candidate: Candidate,
  openJobs: Job[],
  liveContext?: CandidateAssistantContext
): Promise<CandidateAssistantResult> {
  const ai = getGeminiClient();
  const jobDigest = openJobs
    .slice(0, 8)
    .map((j) => `- ${j.title} (${j.department}, ${j.location}): skills [${j.requiredSkills.join(', ')}], ${j.experienceMinYears}+ yrs`)
    .join('\n');

  const appDigest =
    liveContext?.applications.length
      ? liveContext.applications
          .map((a) => `- ${a.jobTitle} (${a.department}): Status = "${a.publicStatus}" (updated ${new Date(a.updatedAt).toLocaleDateString()})`)
          .join('\n')
      : 'No active applications submitted yet.';

  const interviewDigest =
    liveContext?.interviews.length
      ? liveContext.interviews
          .map(
            (iv) =>
              `- ${iv.jobTitle} | ${iv.round} | ${iv.scheduledDate} at ${iv.scheduledTime} (${iv.durationMinutes} min, ${iv.mode}) | Status: ${iv.status}${iv.meetingLink ? ` | Link: ${iv.meetingLink}` : ''}`
          )
          .join('\n')
      : 'No interviews currently scheduled.';

  const asmDigest =
    liveContext?.assessments.length
      ? liveContext.assessments
          .map((a) => `- ${a.title} (${a.jobTitle}): Due ${a.dueDate} | Status: ${a.status}`)
          .join('\n')
      : 'No assessments assigned.';

  const offerDigest =
    liveContext?.offers.length
      ? liveContext.offers
          .map((o) => `- ${o.jobTitle} (${o.location}): Status ${o.status} | Joining ${o.joiningDate}`)
          .join('\n')
      : 'No released offers yet.';

  const historyDigest = (liveContext?.history || [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Candidate' : 'Assistant'}: ${m.text.slice(0, 500)}`)
    .join('\n');

  const prompt = [
    `Authenticated Candidate Profile:`,
    `Name: ${candidate.name} | Headline: ${candidate.headline} | Experience: ${candidate.totalExperienceYears} yrs | Education: ${candidate.educationLevel}`,
    `Skills: ${candidate.skills.join(', ') || 'None listed'}`,
    `Certifications: ${candidate.certifications.join(', ') || 'None listed'}`,
    `\nLIVE Real-Time Application Status (candidate-safe public view):`,
    appDigest,
    `\nLIVE Scheduled Interviews:`,
    interviewDigest,
    `\nLIVE Assessments:`,
    asmDigest,
    `\nLIVE Released Offers:`,
    offerDigest,
    `\nOpen Public Jobs:\n${jobDigest}`,
    historyDigest ? `\nRecent Conversation History:\n${historyDigest}` : '',
    `\nCurrent Candidate Question: ${question}`,
  ]
    .filter(Boolean)
    .join('\n');

  const systemInstruction = [
    'You are the NAKSHATARA AI Recruitment Assistant inside the Candidate Portal for Nakshatra IT Solutions India Pvt. Ltd.',
    'Answer clearly, warmly, and concisely in plain text (short paragraphs or bullet lines, no heavy markdown tables).',
    'Use the LIVE data above directly when answering about application status, interview dates/times/links, assessments, or offers. Never invent dates, times, or links that are not in the LIVE data.',
    'Official Interview Schedule FAQs:',
    '- Rescheduling: Request a new slot at least 24 hours in advance via Live Messages (/candidate/messages) so the recruiting team can confirm with the panel.',
    '- Joining video rounds: Join 5 minutes early using the meeting link in your Interviews tab (/candidate/interviews). Test camera/mic beforehand in the Video Practice Room (/candidate/mock-interview).',
    '- Typical round duration: 30–60 minutes depending on whether it is Screening, Technical, System Design, or Culture Fit.',
    '- Feedback timeline: Our hiring team shares updates within 3–5 business days after each completed round.',
    '- Dress code & setup: Smart casual, quiet space, stable internet, and a copy of your resume handy.',
    '- Assessments: Complete assigned assessments before the due date inside the Assessments tab (/candidate/assessments).',
    'When asked for prep tips, tailor concrete tips to the candidate’s actual upcoming interview role, round type, and skill profile.',
    'STRICT PRIVACY RULE: Never mention internal HR notes, numeric matching percentages, rejection criteria, or other candidates.',
    'Return 0–2 helpful suggestedActions using ONLY these paths: /candidate, /candidate/profile, /candidate/jobs, /candidate/applications, /candidate/interviews, /candidate/mock-interview, /candidate/roadmap, /candidate/assessments, /candidate/offers, /candidate/messages.',
    'Return 2–3 short follow-up quickReplies tailored to the conversation.',
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          answer: { type: 'string' },
          intent: {
            type: 'string',
            enum: ['status_check', 'interview_schedule', 'faq', 'prep_tips', 'job_discovery', 'general'],
          },
          suggestedActions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                path: { type: 'string' },
              },
              required: ['label', 'path'],
            },
          },
          quickReplies: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['answer', 'intent', 'suggestedActions', 'quickReplies'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty response from Recruitment Assistant.');
  const parsed = JSON.parse(raw) as CandidateAssistantResult;
  return {
    answer: String(parsed.answer || '').trim() || 'I checked your account and am ready to help with your applications or interviews.',
    intent: parsed.intent || 'general',
    suggestedActions: (parsed.suggestedActions || [])
      .filter((a) => a && typeof a.label === 'string' && VALID_CANDIDATE_PATHS.has(a.path))
      .slice(0, 2),
    quickReplies: (parsed.quickReplies || []).filter((q) => typeof q === 'string' && q.trim()).slice(0, 3),
  };
}

export async function generateOfferLetterDraft(input: {
  candidateName: string;
  jobTitle: string;
  department: string;
  location: string;
  annualCompensation: number;
  bonusPercent: number;
  equityGrant?: string;
  joiningDate: string;
}): Promise<string> {
  const ai = getGeminiClient();
  const bonusAmount = Math.round((input.annualCompensation * input.bonusPercent) / 100);
  const prompt = [
    `Write a polished, warm, legally neutral corporate employment offer letter from Nakshatra IT Solutions India Pvt. Ltd. (NISI).`,
    `Candidate: ${input.candidateName}`,
    `Role: ${input.jobTitle}`,
    `Department: ${input.department}`,
    `Work Location: ${input.location}`,
    `Annual Fixed Compensation: ₹${input.annualCompensation.toLocaleString('en-IN')}`,
    `Target Performance Bonus: ${input.bonusPercent}% (₹${bonusAmount.toLocaleString('en-IN')})`,
    input.equityGrant ? `Equity / Stock Grant: ${input.equityGrant}` : '',
    `Proposed Joining Date: ${input.joiningDate}`,
    `Include sections: Opening Welcome, Compensation Summary, Role & Reporting Expectations, Next Steps & Acceptance Window (7 business days). Keep it concise and executive-ready.`,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are a senior HR director drafting clean, compliant corporate employment offer letters in plain structured text.',
    input: prompt,
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) throw new Error('Empty offer letter draft returned by Gemini.');
  return text;
}

const FILLER_REGEX = /\b(um|uh|er|ah|like|basically|actually|you know|sort of|kind of)\b/gi;

export function countFillerWords(text: string): number {
  const matches = text.match(FILLER_REGEX);
  return matches ? matches.length : 0;
}

export function computeWordsPerMinute(text: string, durationSeconds?: number): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (!words) return 0;
  const secs = Math.max(8, durationSeconds || Math.round((words / 125) * 60));
  return Math.min(260, Math.max(30, Math.round((words / secs) * 60)));
}

export async function transcribeInterviewAudio(base64Audio: string, mimeType: string): Promise<string> {
  const audioAi = getAudioGeminiClient();
  const safeMime = mimeType.split(';')[0].trim() || 'audio/webm';
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: base64Audio,
        mime_type: safeMime,
      },
      {
        type: 'text',
        text: 'Transcribe this spoken interview answer verbatim, including natural filler words like um or uh if spoken.',
      },
    ],
    store: false,
  });
  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('No speech could be transcribed from the recorded audio.');
  }
  return text;
}

export async function synthesizeInterviewerSpeech(text: string): Promise<{ data: string; mimeType: string }> {
  const audioAi = getAudioGeminiClient();
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: text.slice(0, 700),
        annotations: [
          {
            type: 'speech_metadata',
            style: 'Warm, calm, articulate senior technical interviewer',
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: 'en-US',
          voice: 'Kore',
        },
      ],
    },
    store: false,
  });
  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('TTS returned no audio data.');
  }
  return { data: audio.data, mimeType: audio.mime_type || 'audio/wav' };
}

export async function generateMockInterviewQuestion(input: {
  candidate: Candidate;
  jobTitle: string;
  jobSkills: string[];
  track: string;
  difficulty: 'foundational' | 'standard' | 'senior';
  questionNumber: number;
  totalQuestions: number;
  history: { speaker: 'agent' | 'candidate'; text: string }[];
}): Promise<{ question: string; focusArea: string }> {
  const ai = getGeminiClient();
  const transcript = input.history
    .slice(-8)
    .map((h) => `${h.speaker === 'agent' ? 'Interviewer' : 'Candidate'}: ${h.text}`)
    .join('\n');

  const prompt = [
    `Generate interview question ${input.questionNumber} of ${input.totalQuestions} for an enterprise mock interview at Nakshatra IT Solutions India Pvt. Ltd.`,
    `Role: ${input.jobTitle} | Track: ${input.track} | Difficulty: ${input.difficulty}`,
    `Required role skills: ${input.jobSkills.join(', ') || 'General engineering & problem solving'}`,
    `Candidate background: ${input.candidate.totalExperienceYears} yrs experience, skills [${input.candidate.skills.join(', ')}]`,
    transcript ? `\nConversation so far:\n${transcript}` : '\nThis is the opening question.',
    `Ask ONE crisp, realistic, conversational interview question (max 2 sentences). Adapt directly to the candidate's previous answer if present. Avoid protected characteristics.`,
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are Aria, an enterprise AI talent interviewer. Ask sharp, fair, encouraging questions tailored to role requirements and return strict JSON.',
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          focusArea: { type: 'string' },
        },
        required: ['question', 'focusArea'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty interview question returned by Gemini.');
  return JSON.parse(raw) as { question: string; focusArea: string };
}

export async function analyzeInterviewTurnEmotion(input: {
  question: string;
  answer: string;
  durationSeconds?: number;
  jobTitle: string;
}): Promise<EmotionSnapshot> {
  const ai = getGeminiClient();
  const fillerWordCount = countFillerWords(input.answer);
  const wordsPerMinute = computeWordsPerMinute(input.answer, input.durationSeconds);

  const prompt = [
    `Analyze the candidate's spoken answer transcript for emotional tone, composure, clarity, and delivery signals.`,
    `Target role: ${input.jobTitle}`,
    `Question asked: ${input.question}`,
    `Candidate answer transcript: "${input.answer}"`,
    `Measured delivery metrics: ${wordsPerMinute} WPM, ${fillerWordCount} filler words.`,
    `Return objective, constructive scores from 0 to 100 and ONE concise coaching cue (under 22 words). Do not judge demographic traits.`,
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are an unbiased interview speech & emotion analyst. Assess emotional tone strictly from linguistic confidence, structure, hedging, energy, and composure in the transcript. Return strict JSON.',
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          dominantEmotion: {
            type: 'string',
            enum: ['confident', 'calm', 'enthusiastic', 'focused', 'hesitant', 'stressed', 'neutral'],
          },
          sentiment: { type: 'string', enum: ['positive', 'neutral', 'cautious'] },
          confidenceScore: { type: 'number' },
          clarityScore: { type: 'number' },
          composureScore: { type: 'number' },
          energyScore: { type: 'number' },
          coachingCue: { type: 'string' },
        },
        required: [
          'dominantEmotion',
          'sentiment',
          'confidenceScore',
          'clarityScore',
          'composureScore',
          'energyScore',
          'coachingCue',
        ],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty emotion analysis returned by Gemini.');
  const parsed = JSON.parse(raw) as {
    dominantEmotion: EmotionLabel;
    sentiment: 'positive' | 'neutral' | 'cautious';
    confidenceScore: number;
    clarityScore: number;
    composureScore: number;
    energyScore: number;
    coachingCue: string;
  };
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  return {
    dominantEmotion: parsed.dominantEmotion,
    sentiment: parsed.sentiment,
    confidenceScore: clamp(parsed.confidenceScore),
    clarityScore: clamp(parsed.clarityScore),
    composureScore: clamp(parsed.composureScore),
    energyScore: clamp(parsed.energyScore),
    fillerWordCount,
    wordsPerMinute,
    coachingCue: parsed.coachingCue,
  };
}

export async function generateRecruiterFeedbackReport(
  session: MockInterviewSession
): Promise<MockInterviewFeedbackReport> {
  const ai = getGeminiClient();
  const candidateTurns = session.turns.filter((t) => t.speaker === 'candidate');
  const emotionTurns = candidateTurns.filter((t) => t.emotion);

  const avg = (fn: (t: (typeof emotionTurns)[number]) => number) =>
    emotionTurns.length ? Math.round(emotionTurns.reduce((s, t) => s + fn(t), 0) / emotionTurns.length) : 0;

  const emotionCounts = new Map<EmotionLabel, number>();
  for (const t of emotionTurns) {
    if (!t.emotion) continue;
    emotionCounts.set(t.emotion.dominantEmotion, (emotionCounts.get(t.emotion.dominantEmotion) || 0) + 1);
  }
  const totalEmotions = Math.max(1, emotionTurns.length);
  const distribution = Array.from(emotionCounts.entries())
    .map(([emotion, count]) => ({
      emotion,
      count,
      percent: Math.round((count / totalEmotions) * 100),
    }))
    .sort((a, b) => b.count - a.count);

  const dominantTone: EmotionLabel = distribution[0]?.emotion || 'neutral';
  const totalFillerWords = candidateTurns.reduce((s, t) => s + (t.emotion?.fillerWordCount || 0), 0);
  const avgWordsPerMinute = avg((t) => t.emotion?.wordsPerMinute || 0);

  const transcript = session.turns
    .map(
      (t) =>
        `[${t.speaker === 'agent' ? 'Interviewer' : 'Candidate'}] ${t.text}${
          t.emotion
            ? ` (Emotion: ${t.emotion.dominantEmotion}, Conf: ${t.emotion.confidenceScore}, Clarity: ${t.emotion.clarityScore}, WPM: ${t.emotion.wordsPerMinute})`
            : ''
        }`
    )
    .join('\n\n');

  const prompt = [
    `Generate an automated, unbiased Recruiter Feedback Report for a completed AI Mock Interview.`,
    `Role: ${session.jobTitle} | Track: ${session.track} | Difficulty: ${session.difficulty}`,
    `Total Candidate Turns: ${candidateTurns.length}`,
    `Emotion Metrics — Avg Confidence: ${avg((t) => t.emotion?.confidenceScore || 0)}/100, Avg Clarity: ${avg((t) => t.emotion?.clarityScore || 0)}/100, Avg Composure: ${avg((t) => t.emotion?.composureScore || 0)}/100, Total Fillers: ${totalFillerWords}, Avg Pace: ${avgWordsPerMinute} WPM`,
    `\nFull Transcript:\n${transcript.slice(0, 14000)}`,
    `Evaluate strictly on role-relevant engineering/problem-solving evidence and communication clarity. Provide exactly 5 competency entries, 3 strengths, 2-3 growthAreas, and 2 recommendedFollowUpQuestions for a live human interviewer.`,
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are an enterprise talent calibration architect writing objective, evidence-backed recruiter feedback reports. Remind readers that final hiring decisions belong to human panels. Return strict JSON matching the schema.',
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          overallReadinessScore: { type: 'number' },
          hireSignal: {
            type: 'string',
            enum: ['strong_hire_signal', 'hire_signal', 'developing', 'needs_practice'],
          },
          executiveSummary: { type: 'string' },
          competencies: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                score: { type: 'number' },
                observation: { type: 'string' },
              },
              required: ['label', 'score', 'observation'],
            },
          },
          strengths: { type: 'array', items: { type: 'string' } },
          growthAreas: { type: 'array', items: { type: 'string' } },
          recommendedFollowUpQuestions: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'overallReadinessScore',
          'hireSignal',
          'executiveSummary',
          'competencies',
          'strengths',
          'growthAreas',
          'recommendedFollowUpQuestions',
        ],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty recruiter feedback report returned by Gemini.');
  const parsed = JSON.parse(raw) as {
    overallReadinessScore: number;
    hireSignal: MockInterviewFeedbackReport['hireSignal'];
    executiveSummary: string;
    competencies: { label: string; score: number; observation: string }[];
    strengths: string[];
    growthAreas: string[];
    recommendedFollowUpQuestions: string[];
  };
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));

  return {
    overallReadinessScore: clamp(parsed.overallReadinessScore),
    hireSignal: parsed.hireSignal,
    executiveSummary: parsed.executiveSummary,
    competencies: parsed.competencies.map((c) => ({ ...c, score: clamp(c.score) })),
    emotionProfile: {
      dominantTone,
      avgConfidence: avg((t) => t.emotion?.confidenceScore || 0),
      avgClarity: avg((t) => t.emotion?.clarityScore || 0),
      avgComposure: avg((t) => t.emotion?.composureScore || 0),
      avgEnergy: avg((t) => t.emotion?.energyScore || 0),
      distribution,
    },
    strengths: parsed.strengths,
    growthAreas: parsed.growthAreas,
    recommendedFollowUpQuestions: parsed.recommendedFollowUpQuestions,
    totalFillerWords,
    avgWordsPerMinute,
    generatedAt: new Date().toISOString(),
  };
}

export interface BiasFlag {
  phrase: string;
  category: 'gendered' | 'age' | 'exclusionary' | 'jargon' | 'credential_inflation';
  severity: 'low' | 'medium' | 'high';
  suggestion: string;
  rationale: string;
}

export interface BiasScanResult {
  inclusionScore: number;
  summary: string;
  flags: BiasFlag[];
  rewrittenDescription: string;
}

export async function scanJobDescriptionForBias(input: {
  title: string;
  description: string;
  skills: string[];
}): Promise<BiasScanResult> {
  const ai = getGeminiClient();
  const prompt = [
    `Audit the following job description for unconscious bias, exclusionary language, gendered phrasing, age coding, aggressive idioms, or unnecessary credential barriers.`,
    `Role Title: ${input.title}`,
    `Required Skills: ${input.skills.join(', ') || 'None specified'}`,
    `Description:\n${input.description.slice(0, 6000)}`,
    `Return an inclusionScore (0-100), a concise 1-sentence summary, an array of specific flags (empty if clean), and a clean, inclusive rewrittenDescription preserving all technical rigor.`,
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are an enterprise hiring fairness & compliance auditor. Spot subtle bias without inventing problems, offer pragmatic neutral replacements, and return strict JSON.',
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          inclusionScore: { type: 'number' },
          summary: { type: 'string' },
          flags: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                phrase: { type: 'string' },
                category: {
                  type: 'string',
                  enum: ['gendered', 'age', 'exclusionary', 'jargon', 'credential_inflation'],
                },
                severity: { type: 'string', enum: ['low', 'medium', 'high'] },
                suggestion: { type: 'string' },
                rationale: { type: 'string' },
              },
              required: ['phrase', 'category', 'severity', 'suggestion', 'rationale'],
            },
          },
          rewrittenDescription: { type: 'string' },
        },
        required: ['inclusionScore', 'summary', 'flags', 'rewrittenDescription'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty bias scan response returned by Gemini.');
  const parsed = JSON.parse(raw) as BiasScanResult;
  return {
    ...parsed,
    inclusionScore: Math.max(0, Math.min(100, Math.round(Number(parsed.inclusionScore) || 0))),
  };
}

export interface RoadmapWeek {
  week: number;
  theme: string;
  focusSkills: string[];
  tasks: string[];
  miniProject: string;
  interviewPracticePrompt: string;
}

export interface SkillRoadmapResult {
  targetRole: string;
  currentAlignmentPercent: number;
  projectedReadinessPercent: number;
  summary: string;
  weeks: RoadmapWeek[];
}

export async function generateCandidateSkillRoadmap(input: {
  candidate: Candidate;
  job: Job;
  matchedSkills: string[];
  missingSkills: string[];
  currentAlignmentPercent: number;
}): Promise<SkillRoadmapResult> {
  const ai = getGeminiClient();
  const prompt = [
    `Create a personalized, practical 4-week (30-day) upskilling and interview readiness roadmap for a candidate targeting an open role at Nakshatra IT Solutions India Pvt. Ltd.`,
    `Target Role: ${input.job.title} (${input.job.department}, ${input.job.experienceMinYears}+ yrs)`,
    `Candidate Current Skills: ${input.candidate.skills.join(', ') || 'None listed'} (${input.candidate.totalExperienceYears} yrs exp)`,
    `Matched Skills: ${input.matchedSkills.join(', ') || 'None'}`,
    `Priority Skill Gaps: ${input.missingSkills.join(', ') || 'Deepen existing core skills for senior impact'}`,
    `Current Deterministic Alignment: ${input.currentAlignmentPercent}%`,
    `Return exactly 4 weekly blocks with 3 concrete tasks each, one portfolio-ready miniProject, and one realistic interviewPracticePrompt.`,
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are an expert technical career mentor. Deliver concrete, achievable 30-day study and build plans tailored strictly to the role requirements. Return strict JSON.',
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          projectedReadinessPercent: { type: 'number' },
          summary: { type: 'string' },
          weeks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                week: { type: 'number' },
                theme: { type: 'string' },
                focusSkills: { type: 'array', items: { type: 'string' } },
                tasks: { type: 'array', items: { type: 'string' } },
                miniProject: { type: 'string' },
                interviewPracticePrompt: { type: 'string' },
              },
              required: ['week', 'theme', 'focusSkills', 'tasks', 'miniProject', 'interviewPracticePrompt'],
            },
          },
        },
        required: ['projectedReadinessPercent', 'summary', 'weeks'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty roadmap returned by Gemini.');
  const parsed = JSON.parse(raw) as {
    projectedReadinessPercent: number;
    summary: string;
    weeks: RoadmapWeek[];
  };
  return {
    targetRole: input.job.title,
    currentAlignmentPercent: input.currentAlignmentPercent,
    projectedReadinessPercent: Math.max(
      input.currentAlignmentPercent,
      Math.min(98, Math.round(Number(parsed.projectedReadinessPercent) || input.currentAlignmentPercent + 15))
    ),
    summary: parsed.summary,
    weeks: parsed.weeks.slice(0, 4),
  };
}

export async function generateComparisonBrief(
  candidatesDigest: {
    label: string;
    jobTitle: string;
    matchPercentage: number;
    skillsAlignment: number;
    experienceAlignment: number;
    educationAlignment: number;
    missingRequirements: string[];
    stage: string;
  }[]
): Promise<{
  headline: string;
  neutralAnalysis: string;
  differentiators: { label: string; highlight: string }[];
  panelQuestions: string[];
}> {
  const ai = getGeminiClient();
  const prompt = [
    `Write a neutral, structured hiring-committee comparison brief for the following candidates.`,
    `Do NOT alter or invent any match scores, and do NOT recommend final hire/reject decisions — present trade-offs objectively for human panel review.`,
    candidatesDigest
      .map(
        (c) =>
          `- ${c.label} (${c.jobTitle}, stage: ${c.stage}): Match ${c.matchPercentage}% | Skills ${c.skillsAlignment}% | Exp ${c.experienceAlignment}% | Edu ${c.educationAlignment}% | Missing: ${c.missingRequirements.join(', ') || 'None'}`
      )
      .join('\n'),
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are an objective recruitment calibration analyst preparing hiring panel briefs. Compare strictly on job-relevant evidence. Return strict JSON.',
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          headline: { type: 'string' },
          neutralAnalysis: { type: 'string' },
          differentiators: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                highlight: { type: 'string' },
              },
              required: ['label', 'highlight'],
            },
          },
          panelQuestions: { type: 'array', items: { type: 'string' } },
        },
        required: ['headline', 'neutralAnalysis', 'differentiators', 'panelQuestions'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty comparison brief returned by Gemini.');
  return JSON.parse(raw);
}

export interface CopilotDynamicQuestion {
  question: string;
  category: 'technical_deep_dive' | 'behavioral_star' | 'architecture_tradeoff' | 'metric_probe';
  whyAsk: string;
}

export interface CopilotAnalysisResult {
  sentiment: 'positive' | 'neutral' | 'cautious';
  sentimentScore: number; // 0-100
  confidenceLevel: number; // 0-100
  engagementSignal: string;
  keyClaims: string[];
  greenFlags: string[];
  probeAreas: string[];
  dynamicQuestions: CopilotDynamicQuestion[];
}

export async function analyzeLiveCopilotSegment(input: {
  jobTitle: string;
  jobSkills: string[];
  candidateName: string;
  recentTranscript: string;
  alreadyAsked: string[];
}): Promise<CopilotAnalysisResult> {
  const ai = getGeminiClient();
  const prompt = [
    `You are a live AI Interview Copilot assisting an enterprise technical interviewer in real time.`,
    `Role: ${input.jobTitle} | Target Skills: ${input.jobSkills.join(', ') || 'Core engineering & communication'}`,
    `Candidate: ${input.candidateName}`,
    input.alreadyAsked.length > 0
      ? `Already asked questions (do NOT repeat):\n${input.alreadyAsked.slice(-6).map((q) => `- ${q}`).join('\n')}`
      : '',
    `\nLive Transcript Snippet:\n"""\n${input.recentTranscript.slice(-4500)}\n"""`,
    `Analyze the candidate's response tone, clarity, and evidence strictly against job competencies. Do not comment on protected traits or accents.`,
    `Return sentiment ('positive'|'neutral'|'cautious'), sentimentScore (0-100), confidenceLevel (0-100), short engagementSignal (2-4 words), up to 3 factual keyClaims, up to 3 greenFlags, up to 2 probeAreas, and EXACTLY 3 sharp, dynamic follow-up questions with category and brief whyAsk rationale.`,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are an unbiased real-time interview copilot for hiring panels. Suggest sharp, fair, context-aware follow-up questions and concise sentiment/evidence signals as strict JSON.',
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          sentiment: { type: 'string', enum: ['positive', 'neutral', 'cautious'] },
          sentimentScore: { type: 'number' },
          confidenceLevel: { type: 'number' },
          engagementSignal: { type: 'string' },
          keyClaims: { type: 'array', items: { type: 'string' } },
          greenFlags: { type: 'array', items: { type: 'string' } },
          probeAreas: { type: 'array', items: { type: 'string' } },
          dynamicQuestions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                question: { type: 'string' },
                category: {
                  type: 'string',
                  enum: ['technical_deep_dive', 'behavioral_star', 'architecture_tradeoff', 'metric_probe'],
                },
                whyAsk: { type: 'string' },
              },
              required: ['question', 'category', 'whyAsk'],
            },
          },
        },
        required: [
          'sentiment',
          'sentimentScore',
          'confidenceLevel',
          'engagementSignal',
          'keyClaims',
          'greenFlags',
          'probeAreas',
          'dynamicQuestions',
        ],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty copilot analysis returned by Gemini.');
  const parsed = JSON.parse(raw) as CopilotAnalysisResult;
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  return {
    ...parsed,
    sentimentScore: clamp(parsed.sentimentScore),
    confidenceLevel: clamp(parsed.confidenceLevel),
    dynamicQuestions: (parsed.dynamicQuestions || []).slice(0, 3),
  };
}

export async function draftOutreachTemplateWithGemini(input: {
  goal: string;
  tone: 'executive' | 'warm' | 'concise' | 'technical';
  roleTitle?: string;
}): Promise<{
  subject: string;
  body: string;
  followUpSubject: string;
  followUpBody: string;
}> {
  const ai = getGeminiClient();
  const prompt = [
    'Write a high-converting, respectful recruiting outreach email AND a brief follow-up email for NAKSHATARA AI (Nakshatra IT Solutions India Pvt. Ltd.).',
    `Campaign goal: ${input.goal}`,
    `Tone: ${input.tone}`,
    `Target role (optional): ${input.roleTitle || 'Open engineering and product roles'}`,
    'Include relevant merge tags verbatim where natural: {{candidateName}}, {{jobTitle}}, {{matchScore}}, {{stage}}, {{companyName}}.',
    'Do not use pushy spam phrases. Keep emails concise and human.',
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          subject: { type: 'string' },
          body: { type: 'string' },
          followUpSubject: { type: 'string' },
          followUpBody: { type: 'string' },
        },
        required: ['subject', 'body', 'followUpSubject', 'followUpBody'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty outreach draft returned by Gemini.');
  return JSON.parse(raw) as {
    subject: string;
    body: string;
    followUpSubject: string;
    followUpBody: string;
  };
}

export interface VideoPracticeFeedback {
  overallScore: number;
  clarityScore: number;
  structureScore: number;
  pacingScore: number;
  presenceScore: number;
  estimatedWpm: number;
  fillerWordCount: number;
  detectedFillers: string[];
  summary: string;
  starBreakdown: {
    situation: boolean;
    task: boolean;
    action: boolean;
    result: boolean;
    note: string;
  };
  strengths: string[];
  improvements: string[];
  suggestedStrongerAnswer: string;
}

export async function evaluateVideoPracticeAnswer(input: {
  question: string;
  roleTitle: string;
  category: string;
  transcript: string;
  durationSeconds: number;
  cameraEnabled: boolean;
}): Promise<VideoPracticeFeedback> {
  const ai = getGeminiClient();
  const words = input.transcript.trim().split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const safeDuration = Math.max(input.durationSeconds || 0, 5);
  const wpm = Math.round((wordCount / safeDuration) * 60);
  const fillerRegex = /\b(um|uh|like|basically|actually|you know|sort of|kind of|literally)\b/gi;
  const fillerMatches = (input.transcript.match(fillerRegex) || []).map((w) => w.toLowerCase());
  const uniqueFillers = Array.from(new Set(fillerMatches)).slice(0, 6);

  const prompt = [
    'You are an executive interview coach evaluating a candidate’s recorded mock video interview answer.',
    `Target Role: ${input.roleTitle}`,
    `Question Category: ${input.category}`,
    `Question Asked: "${input.question}"`,
    `Recording Mode: ${input.cameraEnabled ? 'Video + Audio' : 'Audio / Text Practice'}`,
    `Duration: ${safeDuration} seconds (${wordCount} words, ~${wpm} WPM)`,
    `Detected filler words (${fillerMatches.length}): ${uniqueFillers.join(', ') || 'None'}`,
    `Candidate Answer Transcript:\n"""\n${input.transcript}\n"""`,
    'Give honest, constructive, specific feedback. Score each metric 0-100. Ideal interview pacing is 125-155 WPM.',
    'Note: Do NOT fabricate claims about facial expressions or clothing since only transcript + timing metadata is analysed; phrase presence feedback around vocal energy, directness, structure, and camera-ready framing cues.',
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          overallScore: { type: 'number' },
          clarityScore: { type: 'number' },
          structureScore: { type: 'number' },
          pacingScore: { type: 'number' },
          presenceScore: { type: 'number' },
          summary: { type: 'string' },
          starBreakdown: {
            type: 'object',
            properties: {
              situation: { type: 'boolean' },
              task: { type: 'boolean' },
              action: { type: 'boolean' },
              result: { type: 'boolean' },
              note: { type: 'string' },
            },
            required: ['situation', 'task', 'action', 'result', 'note'],
          },
          strengths: { type: 'array', items: { type: 'string' } },
          improvements: { type: 'array', items: { type: 'string' } },
          suggestedStrongerAnswer: { type: 'string' },
        },
        required: [
          'overallScore',
          'clarityScore',
          'structureScore',
          'pacingScore',
          'presenceScore',
          'summary',
          'starBreakdown',
          'strengths',
          'improvements',
          'suggestedStrongerAnswer',
        ],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty video coaching feedback returned by Gemini.');
  const parsed = JSON.parse(raw) as Omit<VideoPracticeFeedback, 'estimatedWpm' | 'fillerWordCount' | 'detectedFillers'>;
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));

  return {
    overallScore: clamp(parsed.overallScore),
    clarityScore: clamp(parsed.clarityScore),
    structureScore: clamp(parsed.structureScore),
    pacingScore: clamp(parsed.pacingScore),
    presenceScore: clamp(parsed.presenceScore),
    estimatedWpm: wpm,
    fillerWordCount: fillerMatches.length,
    detectedFillers: uniqueFillers,
    summary: parsed.summary,
    starBreakdown: parsed.starBreakdown,
    strengths: (parsed.strengths || []).slice(0, 4),
    improvements: (parsed.improvements || []).slice(0, 4),
    suggestedStrongerAnswer: parsed.suggestedStrongerAnswer,
  };
}




