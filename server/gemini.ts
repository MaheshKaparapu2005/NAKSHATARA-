import { GoogleGenAI } from '@google/genai';
import type {
  Candidate,
  EmotionLabel,
  EmotionSnapshot,
  Job,
  MatchingResult,
  EligibilityExtractionResult,
  MockInterviewFeedbackReport,
  MockInterviewSession,
  QuestionEvaluationItem,
  RecordingQuestionPrompt,
  RequirementAiExtraction,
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
  '/candidate/proctored-interview',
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

// ---------------------------------------------------------------------------
// REAL-TIME ID VERIFICATION, PROCTOR FRAME AUDIT & ADAPTIVE AI INTERVIEW
// ---------------------------------------------------------------------------

import type {
  AdaptiveDifficultyLevel,
  IdProofType,
  ProctoredAiSummaryReport,
  ProctoredInterviewSession,
  ProctorFrameAuditResult,
} from '../shared/types.ts';
import { deriveIntegrityVerdict, maskIdNumber } from './proctoring.ts';

export async function verifyIdProofAndFaceWithGemini(input: {
  candidateName: string;
  idType: IdProofType;
  declaredIdNumber: string;
  idImageBase64: string;
  idMimeType: string;
  selfieBase64: string;
  selfieMimeType: string;
}): Promise<{
  isValidIdDocument: boolean;
  detectedIdType: string;
  extractedName: string;
  maskedIdNumber: string;
  hasPortraitPhoto: boolean;
  nameMatchesCandidate: boolean;
  faceMatchConfidence: number;
  faceMatchVerdict: 'strong_match' | 'review_needed' | 'mismatch';
  glareOrBlurScore: number;
  tamperSignals: string[];
  aiRecommendation: 'approved_for_entry' | 'hr_manual_review' | 'retake_required';
  aiRationale: string;
}> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction: [
      'You are an enterprise identity verification specialist reviewing TWO images:',
      'Image 1: A candidate-provided government, employee, or college ID proof card.',
      'Image 2: A live webcam selfie captured moments ago.',
      'Carefully assess document authenticity cues, photo presence, legibility/glare, name match against the declared candidate name, and visual facial similarity between Image 1 portrait and Image 2 selfie.',
      'PRIVACY: Never return the full unmasked ID number; return only the last 4 digits prefixed with XXXX-XXXX-.',
      'Be conservative and fair: if lighting is poor or uncertain, recommend hr_manual_review rather than rejecting the candidate outright. Never infer protected demographic traits.',
      'Return strict JSON matching the schema.',
    ].join('\n'),
    input: [
      { type: 'image', mime_type: input.idMimeType, data: input.idImageBase64 },
      { type: 'image', mime_type: input.selfieMimeType, data: input.selfieBase64 },
      {
        type: 'text',
        text: [
          `Declared Candidate Name: ${input.candidateName}`,
          `Declared ID Type: ${input.idType.replace(/_/g, ' ')}`,
          `Declared Masked Tail: ${maskIdNumber(input.declaredIdNumber)}`,
          'Compare Image 1 (ID Card) with Image 2 (Live Selfie) and output structured verification results.',
        ].join('\n'),
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          isValidIdDocument: { type: 'boolean' },
          detectedIdType: { type: 'string' },
          extractedName: { type: 'string' },
          maskedIdNumber: { type: 'string' },
          hasPortraitPhoto: { type: 'boolean' },
          nameMatchesCandidate: { type: 'boolean' },
          faceMatchConfidence: { type: 'number' },
          faceMatchVerdict: { type: 'string', enum: ['strong_match', 'review_needed', 'mismatch'] },
          glareOrBlurScore: { type: 'number' },
          tamperSignals: { type: 'array', items: { type: 'string' } },
          aiRecommendation: {
            type: 'string',
            enum: ['approved_for_entry', 'hr_manual_review', 'retake_required'],
          },
          aiRationale: { type: 'string' },
        },
        required: [
          'isValidIdDocument',
          'detectedIdType',
          'extractedName',
          'maskedIdNumber',
          'hasPortraitPhoto',
          'nameMatchesCandidate',
          'faceMatchConfidence',
          'faceMatchVerdict',
          'glareOrBlurScore',
          'tamperSignals',
          'aiRecommendation',
          'aiRationale',
        ],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty response received from Gemini Vision ID verification.');
  const parsed = JSON.parse(raw) as {
    isValidIdDocument: boolean;
    detectedIdType: string;
    extractedName: string;
    maskedIdNumber: string;
    hasPortraitPhoto: boolean;
    nameMatchesCandidate: boolean;
    faceMatchConfidence: number;
    faceMatchVerdict: 'strong_match' | 'review_needed' | 'mismatch';
    glareOrBlurScore: number;
    tamperSignals: string[];
    aiRecommendation: 'approved_for_entry' | 'hr_manual_review' | 'retake_required';
    aiRationale: string;
  };

  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  return {
    ...parsed,
    maskedIdNumber: maskIdNumber(parsed.maskedIdNumber || input.declaredIdNumber),
    faceMatchConfidence: clamp(parsed.faceMatchConfidence),
    glareOrBlurScore: clamp(parsed.glareOrBlurScore),
    tamperSignals: (parsed.tamperSignals || []).slice(0, 5),
  };
}

export async function analyzeProctorFrameWithGemini(input: {
  frameBase64: string;
  mimeType: string;
  jobTitle: string;
}): Promise<ProctorFrameAuditResult> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction: [
      'You are an objective online interview proctoring vision inspector.',
      'Inspect this webcam frame strictly for exam-integrity signals:',
      '1. Count clearly visible human faces (faceCount).',
      '2. Detect unauthorised objects visible near the candidate: mobile phone, second laptop/tablet screen, printed notes, open books, earbuds held up suspiciously.',
      '3. Assess spoofRisk (holding up a photo/screen instead of a live person).',
      '4. Classify attentionStatus: focused, looking_away, absent, or obstructed.',
      'Do NOT comment on appearance, age, gender, race, clothing, or home background decor. Return strict JSON.',
    ].join('\n'),
    input: [
      { type: 'image', mime_type: input.mimeType, data: input.frameBase64 },
      { type: 'text', text: `Audit this live interview frame for role: ${input.jobTitle}.` },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          faceCount: { type: 'integer' },
          suspiciousObjects: { type: 'array', items: { type: 'string' } },
          spoofRisk: { type: 'string', enum: ['low', 'medium', 'high'] },
          attentionStatus: {
            type: 'string',
            enum: ['focused', 'looking_away', 'absent', 'obstructed'],
          },
          flagged: { type: 'boolean' },
          summary: { type: 'string' },
        },
        required: [
          'faceCount',
          'suspiciousObjects',
          'spoofRisk',
          'attentionStatus',
          'flagged',
          'summary',
        ],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty response received from proctor frame audit.');
  const parsed = JSON.parse(raw) as Omit<ProctorFrameAuditResult, 'auditedAt'>;
  return {
    faceCount: Math.max(0, Math.min(10, Math.round(Number(parsed.faceCount) || 0))),
    suspiciousObjects: (parsed.suspiciousObjects || []).slice(0, 6),
    spoofRisk: parsed.spoofRisk || 'low',
    attentionStatus: parsed.attentionStatus || 'focused',
    flagged: Boolean(
      parsed.flagged ||
        parsed.faceCount !== 1 ||
        (parsed.suspiciousObjects || []).length > 0 ||
        parsed.spoofRisk === 'high'
    ),
    summary: parsed.summary || 'Frame inspected.',
    auditedAt: new Date().toISOString(),
  };
}

export async function generateAdaptiveProctoredQuestion(input: {
  jobTitle: string;
  jobSkills: string[];
  difficulty: AdaptiveDifficultyLevel;
  questionNumber: number;
  totalQuestions: number;
  previousTranscript: { question: string; answer?: string; score?: number }[];
}): Promise<{ question: string; focusArea: string }> {
  const ai = getGeminiClient();
  const historyBlock = input.previousTranscript
    .slice(-5)
    .map(
      (t, idx) =>
        `Q${idx + 1}: ${t.question}\nA${idx + 1}: ${t.answer || '(skipped)'}${
          typeof t.score === 'number' ? ` [Score: ${t.score}/100]` : ''
        }`
    )
    .join('\n\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction:
      'You are an expert, fair, adaptive technical interviewer inside NAKSHATARA AI. Ask ONE concise, crisp, non-repetitive interview question (max 2 sentences) calibrated strictly to the requested difficulty level. Never reference protected personal traits.',
    input: [
      `Role: ${input.jobTitle}`,
      `Target Skills: ${input.jobSkills.join(', ') || 'Software Engineering, Problem Solving, Architecture'}`,
      `Adaptive Difficulty Level: ${input.difficulty.toUpperCase()}`,
      `Question ${input.questionNumber} of ${input.totalQuestions}`,
      historyBlock ? `\nInterview History:\n${historyBlock}` : '\nThis is the opening question.',
      'Return strict JSON with question and short focusArea (2-4 words).',
    ].join('\n'),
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
  if (!raw) throw new Error('Empty adaptive interview question returned.');
  return JSON.parse(raw) as { question: string; focusArea: string };
}

export async function scoreProctoredAnswer(input: {
  jobTitle: string;
  difficulty: AdaptiveDifficultyLevel;
  question: string;
  answer: string;
}): Promise<{
  aiScore: number;
  technicalDepthScore: number;
  communicationScore: number;
  evidenceNote: string;
}> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction:
      'You are an unbiased interview evaluator. Score the candidate answer objectively from 0-100 on technical depth, clarity/communication, and overall evidence against the question difficulty. Return strict JSON.',
    input: [
      `Role: ${input.jobTitle} | Difficulty: ${input.difficulty}`,
      `Question: ${input.question}`,
      `Answer: "${input.answer.slice(0, 4000)}"`,
      'Provide one concise 1-sentence evidenceNote.',
    ].join('\n'),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          aiScore: { type: 'number' },
          technicalDepthScore: { type: 'number' },
          communicationScore: { type: 'number' },
          evidenceNote: { type: 'string' },
        },
        required: ['aiScore', 'technicalDepthScore', 'communicationScore', 'evidenceNote'],
      },
    },
  });
  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty answer evaluation returned.');
  const parsed = JSON.parse(raw) as {
    aiScore: number;
    technicalDepthScore: number;
    communicationScore: number;
    evidenceNote: string;
  };
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  return {
    aiScore: clamp(parsed.aiScore),
    technicalDepthScore: clamp(parsed.technicalDepthScore),
    communicationScore: clamp(parsed.communicationScore),
    evidenceNote: parsed.evidenceNote,
  };
}

export async function generateCodingChallengeForRole(input: {
  jobTitle: string;
  difficulty: AdaptiveDifficultyLevel;
}): Promise<{
  prompt: string;
  starterCode: string;
  language: 'typescript' | 'python' | 'javascript' | 'sql' | 'pseudocode';
}> {
  const ai = getGeminiClient();
  const isPython = /python|data|ml|ai/i.test(input.jobTitle);
  const isSql = /sql|analyst|database/i.test(input.jobTitle);
  const language: 'typescript' | 'python' | 'sql' = isPython ? 'python' : isSql ? 'sql' : 'typescript';

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction:
      'Create ONE concise, practical 10-minute live coding challenge tailored to the role and difficulty. Keep the prompt under 3 sentences and provide minimal starterCode. Return strict JSON.',
    input: `Role: ${input.jobTitle} | Difficulty: ${input.difficulty} | Preferred Language: ${language}`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          prompt: { type: 'string' },
          starterCode: { type: 'string' },
        },
        required: ['prompt', 'starterCode'],
      },
    },
  });
  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty coding challenge returned.');
  const parsed = JSON.parse(raw) as { prompt: string; starterCode: string };
  return { prompt: parsed.prompt, starterCode: parsed.starterCode, language };
}

export async function evaluateProctoredCodeWithGemini(input: {
  jobTitle: string;
  language: string;
  prompt: string;
  submission: string;
}): Promise<{
  aiScore: number;
  correctnessSummary: string;
  complexityNote: string;
  edgeCasesMissed: string[];
}> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction:
      'Review a live interview coding solution objectively for correctness, readability, algorithmic complexity, and edge cases. Return strict JSON.',
    input: [
      `Role: ${input.jobTitle} | Language: ${input.language}`,
      `Challenge: ${input.prompt}`,
      `Submission:\n${input.submission.slice(0, 5000)}`,
    ].join('\n'),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          aiScore: { type: 'number' },
          correctnessSummary: { type: 'string' },
          complexityNote: { type: 'string' },
          edgeCasesMissed: { type: 'array', items: { type: 'string' } },
        },
        required: ['aiScore', 'correctnessSummary', 'complexityNote', 'edgeCasesMissed'],
      },
    },
  });
  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty code evaluation returned.');
  const parsed = JSON.parse(raw) as {
    aiScore: number;
    correctnessSummary: string;
    complexityNote: string;
    edgeCasesMissed: string[];
  };
  return {
    aiScore: Math.max(0, Math.min(100, Math.round(Number(parsed.aiScore) || 0))),
    correctnessSummary: parsed.correctnessSummary,
    complexityNote: parsed.complexityNote,
    edgeCasesMissed: (parsed.edgeCasesMissed || []).slice(0, 4),
  };
}

export async function generateProctoredSessionReport(
  session: ProctoredInterviewSession
): Promise<ProctoredAiSummaryReport> {
  const ai = getGeminiClient();
  const criticalCount = session.violations.filter((v) => v.severity === 'critical').length;
  const integrityVerdict = deriveIntegrityVerdict(session.trustScore, criticalCount);
  const qaBlock = session.turns
    .map(
      (t) =>
        `Q${t.turnNumber} [${t.difficulty} | ${t.focusArea}]: ${t.question}\nA: ${
          t.candidateAnswer || '(unanswered)'
        }\nScore: ${t.aiScore ?? 'N/A'}/100 — ${t.evidenceNote || ''}`
    )
    .join('\n\n');
  const violationsBlock =
    session.violations.length > 0
      ? session.violations
          .slice(0, 15)
          .map((v) => `- [${v.severity.toUpperCase()}] ${v.type}: ${v.description}`)
          .join('\n')
      : 'None logged.';

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction:
      'You are an enterprise talent calibration & exam-integrity analyst. Produce an objective, evidence-based summary combining technical competency and proctoring integrity. Explicitly frame findings as advisory for human HR review (never issuing final hire/reject decisions). Return strict JSON.',
    input: [
      `Role: ${session.jobTitle} | Final Adaptive Difficulty: ${session.adaptiveDifficulty}`,
      `Trust Score: ${session.trustScore}/100 | Strikes: ${session.strikeCount}/${session.maxStrikes} | Computed Integrity Verdict: ${integrityVerdict}`,
      `ID Verification: ${session.idVerification ? `${session.idVerification.aiRecommendation} (${session.idVerification.faceMatchConfidence}% face match, mode: ${session.idVerification.verificationMode})` : 'Not completed'}`,
      `Liveness Check: ${session.livenessCheck?.passed ? `Passed (${session.livenessCheck.livenessScore}/100)` : 'Incomplete'}`,
      `\nQ&A Transcript:\n${qaBlock.slice(0, 10000)}`,
      session.codeChallenge?.submission
        ? `\nLive Coding Challenge Score: ${session.codeChallenge.aiScore ?? 'N/A'}/100 — ${session.codeChallenge.correctnessSummary || ''}`
        : '',
      `\nMalpractice / Integrity Events:\n${violationsBlock}`,
    ]
      .filter(Boolean)
      .join('\n'),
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
          integrityNarrative: { type: 'string' },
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
          concerns: { type: 'array', items: { type: 'string' } },
          recommendedFollowUpQuestions: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'overallReadinessScore',
          'hireSignal',
          'executiveSummary',
          'integrityNarrative',
          'competencies',
          'strengths',
          'concerns',
          'recommendedFollowUpQuestions',
        ],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty proctored interview summary returned.');
  const parsed = JSON.parse(raw) as Omit<ProctoredAiSummaryReport, 'integrityVerdict' | 'generatedAt'>;
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  return {
    overallReadinessScore: clamp(parsed.overallReadinessScore),
    integrityVerdict,
    hireSignal: parsed.hireSignal,
    executiveSummary: parsed.executiveSummary,
    integrityNarrative: parsed.integrityNarrative,
    competencies: (parsed.competencies || []).slice(0, 5).map((c) => ({ ...c, score: clamp(c.score) })),
    strengths: (parsed.strengths || []).slice(0, 4),
    concerns: (parsed.concerns || []).slice(0, 4),
    recommendedFollowUpQuestions: (parsed.recommendedFollowUpQuestions || []).slice(0, 3),
    generatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// GLOBAL ECOSYSTEM GEMINI AI INTELLIGENCE AGENTS (store: false, strict JSON)
// ---------------------------------------------------------------------------

export async function analyzeClientRequirementWithGemini(input: {
  rawJd: string;
  clientCountry: string;
  clientName?: string;
}): Promise<RequirementAiExtraction> {
  const ai = getGeminiClient();
  const prompt = [
    `Analyze this foreign client job description and return structured recruitment intelligence.`,
    `Client: ${input.clientName || 'International Client'}`,
    `Employment Country: ${input.clientCountry}`,
    `Raw Job Description:\n${input.rawJd.slice(0, 9000)}`,
    `Flag any missing information, ambiguous sponsorship terms, or potentially unlawful age/nationality restrictions under policyReviewFlags.`,
    `Never invent skills or compensation not implied in the text; explicitly list omissions in missingInformation.`,
  ].join('\n\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are the NAKSHATARA AI Requirement Intelligence Agent. Return strictly valid JSON matching the schema.',
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          mandatorySkills: { type: 'array', items: { type: 'string' } },
          optionalSkills: { type: 'array', items: { type: 'string' } },
          minExperienceYears: { type: 'number' },
          educationLevel: { type: 'string' },
          location: { type: 'string' },
          workMode: { type: 'string', enum: ['Remote', 'Hybrid', 'Onsite'] },
          employmentType: { type: 'string' },
          salaryRangeAndCurrency: { type: 'string' },
          sponsorshipSummary: { type: 'string' },
          structuredDescription: { type: 'string' },
          missingInformation: { type: 'array', items: { type: 'string' } },
          screeningCriteria: { type: 'array', items: { type: 'string' } },
          sourcingStrategies: { type: 'array', items: { type: 'string' } },
          policyReviewFlags: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'title',
          'mandatorySkills',
          'optionalSkills',
          'minExperienceYears',
          'educationLevel',
          'location',
          'workMode',
          'employmentType',
          'salaryRangeAndCurrency',
          'sponsorshipSummary',
          'structuredDescription',
          'missingInformation',
          'screeningCriteria',
          'sourcingStrategies',
          'policyReviewFlags',
        ],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty requirement intelligence response returned.');
  return JSON.parse(raw) as RequirementAiExtraction;
}

export async function extractImmigrationDocumentWithGemini(input: {
  documentText: string;
  docType: string;
  declaredCountry: string;
}): Promise<EligibilityExtractionResult> {
  const ai = getGeminiClient();
  const prompt = [
    `Extract non-sensitive structured work authorization metadata from the following document text.`,
    `Document Type: ${input.docType}`,
    `Declared Country of Employment: ${input.declaredCountry}`,
    `Document Text:\n${input.documentText.slice(0, 6000)}`,
    `IMPORTANT: Mask any receipt/document number so only the last 4 characters are visible (e.g., XXXX-1234).`,
    `Do NOT provide legal determinations or equate visa possession with unrestricted work authorization. Flag any missing/inconsistent dates.`,
  ].join('\n\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are an advisory immigration document extraction assistant. Always mask document numbers and advise human compliance/legal review.',
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          detectedVisaCategory: { type: 'string' },
          detectedCountry: { type: 'string' },
          detectedExpiryDate: { type: 'string' },
          detectedEmployerBound: { type: 'boolean' },
          detectedReferenceMasked: { type: 'string' },
          inconsistencies: { type: 'array', items: { type: 'string' } },
          recommendedReviewAction: { type: 'string' },
          confidenceNote: { type: 'string' },
          disclaimer: { type: 'string' },
        },
        required: [
          'detectedVisaCategory',
          'detectedCountry',
          'detectedEmployerBound',
          'detectedReferenceMasked',
          'inconsistencies',
          'recommendedReviewAction',
          'confidenceNote',
          'disclaimer',
        ],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty document extraction response returned.');
  return JSON.parse(raw) as EligibilityExtractionResult;
}

export async function generateVendorIntelligenceWithGemini(summaryPayload: string): Promise<{
  executiveSummary: string;
  topPerformer: string;
  riskFlags: string[];
  recommendations: string[];
}> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are the NAKSHATARA AI Vendor Intelligence Agent. Produce concise, evidence-based staffing vendor insights based strictly on the supplied metrics.',
    input: `Analyze these vendor staffing metrics and return JSON:\n${summaryPayload}`,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          executiveSummary: { type: 'string' },
          topPerformer: { type: 'string' },
          riskFlags: { type: 'array', items: { type: 'string' } },
          recommendations: { type: 'array', items: { type: 'string' } },
        },
        required: ['executiveSummary', 'topPerformer', 'riskFlags', 'recommendations'],
      },
    },
  });
  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty vendor intelligence response returned.');
  return JSON.parse(raw);
}

export async function forecastWorkforceDemandWithGemini(snapshotPayload: string): Promise<{
  headline: string;
  shortageSkills: { skill: string; urgency: string; rationale: string }[];
  trainingRecommendations: string[];
  hiringStrategy: string[];
}> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are the NAKSHATARA AI Future Workforce Demand Predictor. Analyze open client requirements vs internal bench capacity strictly from the provided snapshot.',
    input: `Forecast talent demand and upskilling priorities:\n${snapshotPayload}`,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          headline: { type: 'string' },
          shortageSkills: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                skill: { type: 'string' },
                urgency: { type: 'string' },
                rationale: { type: 'string' },
              },
              required: ['skill', 'urgency', 'rationale'],
            },
          },
          trainingRecommendations: { type: 'array', items: { type: 'string' } },
          hiringStrategy: { type: 'array', items: { type: 'string' } },
        },
        required: ['headline', 'shortageSkills', 'trainingRecommendations', 'hiringStrategy'],
      },
    },
  });
  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty workforce forecast response returned.');
  return JSON.parse(raw);
}

// ---------------------------------------------------------------------------
// AI INTERVIEW RECORDING: AUDIO TRANSCRIPTION (gemini-3.5-transcribe) &
// SEMANTIC QUESTION-WISE EVALUATION (store: false, content-only)
// ---------------------------------------------------------------------------

export async function transcribeInterviewAudioWithGemini(input: {
  audioBase64: string;
  mimeType: string;
  language?: string;
}): Promise<{ transcript: string; uncertain: boolean }> {
  const audioAi = getAudioGeminiClient();
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: input.audioBase64,
        mime_type: input.mimeType,
      },
      {
        type: 'text',
        text: `Transcribe this candidate interview audio verbatim in ${input.language || 'English'}. If speech is silent or unclear, mark it as [UNCLEAR] instead of inventing words.`,
      },
    ],
    store: false,
  });
  const text = (interaction.output_text || '').trim();
  if (!text) {
    return { transcript: '[UNCLEAR — No audible speech detected in recording]', uncertain: true };
  }
  return {
    transcript: text,
    uncertain: /\[UNCLEAR\]/i.test(text),
  };
}

export async function evaluateRecordedInterviewWithGemini(input: {
  jobTitle: string;
  interviewType: string;
  questions: RecordingQuestionPrompt[];
  fullTranscript: string;
}): Promise<{
  questionEvaluations: QuestionEvaluationItem[];
  executiveSummary: string;
  strengths: string[];
  weaknesses: string[];
}> {
  const ai = getGeminiClient();
  const qBlock = input.questions
    .map(
      (q) =>
        `Q${q.questionNumber} [${q.category} | ${q.difficulty} | ${q.startSec}s–${q.endSec ?? q.startSec}s]: ${q.question}\nExpected criteria: ${q.expectedCriteria.join('; ')}\nCandidate typed notes (if any): ${q.candidateTypedNotes || '(none)'}`
    )
    .join('\n\n');

  const prompt = [
    `Evaluate this candidate's actual interview transcript strictly against each question and its criteria.`,
    `Role: ${input.jobTitle} (${input.interviewType})`,
    `Questions:\n${qBlock}`,
    `Full Interview Transcript:\n${input.fullTranscript.slice(0, 14000)}`,
    `RULES: Evaluate semantic technical correctness and reasoning — NOT keyword matching. NEVER invent missing answers: if a question was unanswered or unclear, state that explicitly and score accordingly. NEVER use facial expressions, emotion, accent, or personality inference. Scores must be 0–100 integers.`,
  ].join('\n\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are an evidence-based technical interview evaluator for NAKSHATARA AI. Return strictly valid JSON matching the requested schema.',
    input: prompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          executiveSummary: { type: 'string' },
          strengths: { type: 'array', items: { type: 'string' } },
          weaknesses: { type: 'array', items: { type: 'string' } },
          questionEvaluations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                questionNumber: { type: 'integer' },
                candidateTranscript: { type: 'string' },
                relevance: { type: 'number' },
                correctness: { type: 'number' },
                understanding: { type: 'number' },
                completeness: { type: 'number' },
                problemSolving: { type: 'number' },
                practical: { type: 'number' },
                communication: { type: 'number' },
                feedback: { type: 'string' },
                strengths: { type: 'array', items: { type: 'string' } },
                missingConcepts: { type: 'array', items: { type: 'string' } },
                suggestedAnswer: { type: 'string' },
                improvementSuggestions: { type: 'array', items: { type: 'string' } },
              },
              required: [
                'questionNumber',
                'candidateTranscript',
                'relevance',
                'correctness',
                'understanding',
                'completeness',
                'problemSolving',
                'practical',
                'communication',
                'feedback',
                'strengths',
                'missingConcepts',
                'suggestedAnswer',
                'improvementSuggestions',
              ],
            },
          },
        },
        required: ['executiveSummary', 'strengths', 'weaknesses', 'questionEvaluations'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty interview evaluation response returned.');
  const parsed = JSON.parse(raw) as {
    executiveSummary: string;
    strengths: string[];
    weaknesses: string[];
    questionEvaluations: {
      questionNumber: number;
      candidateTranscript: string;
      relevance: number;
      correctness: number;
      understanding: number;
      completeness: number;
      problemSolving: number;
      practical: number;
      communication: number;
      feedback: string;
      strengths: string[];
      missingConcepts: string[];
      suggestedAnswer: string;
      improvementSuggestions: string[];
    }[];
  };

  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));

  const mapped: QuestionEvaluationItem[] = input.questions.map((q) => {
    const found = parsed.questionEvaluations.find((e) => e.questionNumber === q.questionNumber);
    const scores = {
      relevance: clamp(found?.relevance ?? 0),
      correctness: clamp(found?.correctness ?? 0),
      understanding: clamp(found?.understanding ?? 0),
      completeness: clamp(found?.completeness ?? 0),
      problemSolving: clamp(found?.problemSolving ?? 0),
      practical: clamp(found?.practical ?? 0),
      communication: clamp(found?.communication ?? 0),
    };
    const totalScore = Math.round(
      (scores.relevance +
        scores.correctness +
        scores.understanding +
        scores.completeness +
        scores.problemSolving +
        scores.practical +
        scores.communication) /
        7
    );
    return {
      questionNumber: q.questionNumber,
      category: q.category,
      difficulty: q.difficulty,
      originalQuestion: q.question,
      expectedCriteria: q.expectedCriteria,
      candidateTranscript: found?.candidateTranscript || q.candidateTypedNotes || '[No answer captured]',
      startSec: q.startSec,
      endSec: q.endSec ?? q.startSec,
      scores,
      totalScore,
      feedback: found?.feedback || 'Answer could not be evaluated from the captured transcript.',
      strengths: found?.strengths || [],
      missingConcepts: found?.missingConcepts || [],
      suggestedAnswer: found?.suggestedAnswer || '',
      improvementSuggestions: found?.improvementSuggestions || [],
    };
  });

  return {
    questionEvaluations: mapped,
    executiveSummary: parsed.executiveSummary,
    strengths: parsed.strengths,
    weaknesses: parsed.weaknesses,
  };
}

export async function generateTailoredInterviewQuestionsWithGemini(input: {
  jobTitle: string;
  interviewType: string;
  jobDescription?: string;
  requiredSkills?: string[];
  count?: number;
}): Promise<RecordingQuestionPrompt[]> {
  const ai = getGeminiClient();
  const targetCount = Math.max(3, Math.min(6, input.count ?? 4));
  const skillsLine = input.requiredSkills?.length
    ? `Required Skills: ${input.requiredSkills.join(', ')}`
    : '';
  const jdLine = input.jobDescription?.trim()
    ? `Job Description Excerpt: ${input.jobDescription.trim().slice(0, 2500)}`
    : '';

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are a senior hiring architect designing structured, bias-free technical interview questions. Return strictly valid JSON.',
    input: [
      `Design ${targetCount} structured interview questions tailored specifically for the following role.`,
      `Role: ${input.jobTitle}`,
      `Interview Type: ${input.interviewType}`,
      skillsLine,
      jdLine,
      'Ensure each question tests practical depth, includes 2-3 objective expected criteria, and progresses from foundational to senior problem-solving.',
    ]
      .filter(Boolean)
      .join('\n'),
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                category: { type: 'string' },
                difficulty: { type: 'string', enum: ['standard', 'senior'] },
                question: { type: 'string' },
                expectedCriteria: { type: 'array', items: { type: 'string' } },
              },
              required: ['category', 'difficulty', 'question', 'expectedCriteria'],
            },
          },
        },
        required: ['questions'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty tailored questions response from AI.');
  const parsed = JSON.parse(raw) as {
    questions: {
      category: string;
      difficulty: 'standard' | 'senior';
      question: string;
      expectedCriteria: string[];
    }[];
  };

  if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
    throw new Error('AI did not return any tailored interview questions.');
  }

  return parsed.questions.slice(0, targetCount).map((q, idx) => ({
    questionNumber: idx + 1,
    category: q.category || 'Technical Depth',
    difficulty: q.difficulty === 'senior' ? 'senior' : 'standard',
    question: q.question,
    expectedCriteria: Array.isArray(q.expectedCriteria) && q.expectedCriteria.length > 0
      ? q.expectedCriteria.slice(0, 4)
      : ['Clear rationale', 'Practical trade-offs'],
    startSec: 0,
  }));
}

export async function generateInterviewFollowUpWithGemini(input: {
  jobTitle: string;
  currentQuestion: string;
  candidateNotes: string;
  priorQuestions: string[];
  nextQuestionNumber: number;
}): Promise<RecordingQuestionPrompt> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are an experienced technical interviewer asking ONE concise, targeted follow-up question based strictly on the candidate’s stated answer. Return strictly valid JSON.',
    input: [
      `Role: ${input.jobTitle}`,
      `Previous question: ${input.currentQuestion}`,
      `Candidate response / notes: ${input.candidateNotes.trim().slice(0, 2000)}`,
      input.priorQuestions.length > 0 ? `Already asked:\n- ${input.priorQuestions.join('\n- ')}` : '',
      'Ask one focused follow-up that probes deeper into trade-offs, edge cases, scaling, or measurable impact without repeating prior questions.',
    ]
      .filter(Boolean)
      .join('\n\n'),
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          category: { type: 'string' },
          difficulty: { type: 'string', enum: ['standard', 'senior'] },
          question: { type: 'string' },
          expectedCriteria: { type: 'array', items: { type: 'string' } },
        },
        required: ['category', 'difficulty', 'question', 'expectedCriteria'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Empty follow-up response from AI.');
  const parsed = JSON.parse(raw) as {
    category: string;
    difficulty: 'standard' | 'senior';
    question: string;
    expectedCriteria: string[];
  };

  return {
    questionNumber: input.nextQuestionNumber,
    category: parsed.category || 'Follow-Up Probe',
    difficulty: parsed.difficulty === 'senior' ? 'senior' : 'standard',
    question: parsed.question,
    expectedCriteria: Array.isArray(parsed.expectedCriteria) && parsed.expectedCriteria.length > 0
      ? parsed.expectedCriteria.slice(0, 4)
      : ['Depth of reasoning', 'Concrete edge-case handling'],
    startSec: 0,
  };
}








