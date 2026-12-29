import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type {
  Candidate,
  ClientReviewLinkRecord,
  InterviewHrReviewRecord,
  Job,
  Offer,
  PanelScorecardRatings,
  PanelScorecardSummary,
  RubricTemplateRecord,
} from '../shared/types.ts';

export interface CloudInterviewSummary {
  recordingId: string;
  ownerUid: string;
  candidateName: string;
  jobTitle: string;
  status: 'in_progress' | 'completed' | 'analysis_pending' | 'analysis_completed' | 'archived';
  overallScore?: number;
  decision:
    | 'pending'
    | 'approve_next_round'
    | 'submit_to_client'
    | 'request_another_interview'
    | 'hold'
    | 'reject_documented';
}

export interface CloudNotificationRecord {
  notificationId: string;
  recipientUid: string;
  title: string;
  message: string;
  read: boolean;
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function subscribeFirebaseAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

/** Signs in via Google popup and ensures the verified user's profile doc exists in Firestore. */
export async function signInWithGoogleCloud(): Promise<User> {
  const credential = await signInWithPopup(auth, googleProvider);
  const user = credential.user;
  if (!user.emailVerified) {
    throw new Error('A verified Google email address is required for cloud sync.');
  }

  const userPath = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    const safeName = (user.displayName || user.email?.split('@')[0] || 'User').slice(0, 120);
    const safeEmail = (user.email || '').slice(0, 200);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: safeName,
        email: safeEmail,
        portal: 'candidate',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: safeName,
        email: safeEmail,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
  return user;
}

export async function signOutGoogleCloud(): Promise<void> {
  await signOut(auth);
}

/** Persists a compact interview recording summary (no binary media) to Firestore for the signed-in owner. */
export async function syncInterviewSummaryToCloud(input: {
  recordingId: string;
  candidateName: string;
  jobTitle: string;
  status: CloudInterviewSummary['status'];
}): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;

  const safeId = input.recordingId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (safeId.length < 4) return false;

  const docPath = `interviews/${safeId}`;
  try {
    const ref = doc(db, 'interviews', safeId);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        recordingId: safeId,
        ownerUid: user.uid,
        candidateName: input.candidateName.slice(0, 120) || 'Candidate',
        jobTitle: input.jobTitle.slice(0, 160) || 'Interview Role',
        status: 'in_progress',
        decision: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const nextStatus = input.status === 'completed' ? 'completed' : 'in_progress';
      await updateDoc(ref, {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

/** Loads bounded recipient-scoped notifications from Firestore for the signed-in user. */
export async function fetchCloudNotifications(): Promise<CloudNotificationRecord[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];

  const path = 'notifications';
  try {
    const q = query(
      collection(db, path),
      where('recipientUid', '==', user.uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as CloudNotificationRecord;
      return {
        notificationId: data.notificationId,
        recipientUid: data.recipientUid,
        title: data.title,
        message: data.message,
        read: Boolean(data.read),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/** Syncs a reusable client scoring rubric template to Firestore (sum must equal 100). */
export async function syncRubricToCloud(rubric: RubricTemplateRecord): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const safeId = rubric.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (safeId.length < 4) return false;

  const docPath = `rubrics/${safeId}`;
  try {
    const ref = doc(db, 'rubrics', safeId);
    const snap = await getDoc(ref);
    const base = {
      name: rubric.name.slice(0, 100),
      ...(rubric.clientName ? { clientName: rubric.clientName.slice(0, 120) } : {}),
      technicalKnowledge: rubric.weights.technicalKnowledge,
      answerCorrectness: rubric.weights.answerCorrectness,
      problemSolving: rubric.weights.problemSolving,
      answerRelevance: rubric.weights.answerRelevance,
      answerCompleteness: rubric.weights.answerCompleteness,
      communicationClarity: rubric.weights.communicationClarity,
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, {
        rubricId: safeId,
        ownerUid: user.uid,
        ...base,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, base);
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteRubricFromCloud(rubricId: string): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const safeId = rubricId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (safeId.length < 4) return false;
  const docPath = `rubrics/${safeId}`;
  try {
    await deleteDoc(doc(db, 'rubrics', safeId));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function fetchCloudRubrics(): Promise<Array<{ id: string; name: string; clientName?: string }>> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  const path = 'rubrics';
  try {
    const q = query(collection(db, path), where('ownerUid', '==', user.uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as { rubricId: string; name: string; clientName?: string };
      return { id: data.rubricId, name: data.name, clientName: data.clientName };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/** Syncs non-sensitive client review link metadata (never passcodes/tokens/PII) to Firestore. */
export async function syncClientLinkToCloud(link: ClientReviewLinkRecord): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const safeId = link.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (safeId.length < 4) return false;
  const docPath = `clientLinks/${safeId}`;
  try {
    const ref = doc(db, 'clientLinks', safeId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        linkId: safeId,
        ownerUid: user.uid,
        label: link.label.slice(0, 120),
        clientName: link.clientName.slice(0, 120),
        candidateCount: Math.max(1, Math.min(10, link.recordingIds.length)),
        passcodeProtected: Boolean(link.passcodeProtected),
        revoked: false,
        expiresAt: link.expiresAt.slice(0, 64),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        revoked: Boolean(link.revoked),
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

/** Appends an immutable HR decision record to Firestore when the parent interview doc exists and user is admin. */
export async function syncDecisionToCloud(input: {
  recordingId: string;
  decision: InterviewHrReviewRecord['decision'];
  notes: string;
}): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const safeRecId = input.recordingId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const decisionId = `dec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const docPath = `interviews/${safeRecId}/decisions/${decisionId}`;
  try {
    const parentRef = doc(db, 'interviews', safeRecId);
    const parentSnap = await getDoc(parentRef);
    if (!parentSnap.exists()) return false;
    await setDoc(doc(db, 'interviews', safeRecId, 'decisions', decisionId), {
      decisionId,
      recordingId: safeRecId,
      reviewerUid: user.uid,
      decision: input.decision,
      notes: input.notes.slice(0, 1500),
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

/** Syncs a compact Job requisition summary to Firestore for the verified signed-in owner. */
export async function syncJobToCloud(job: Job): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const safeId = job.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (safeId.length < 4) return false;
  const docPath = `jobs/${safeId}`;
  const status = (
    job.status === 'active'
      ? 'open'
      : ['draft', 'paused', 'closed'].includes(job.status)
      ? job.status
      : 'draft'
  ) as 'draft' | 'open' | 'paused' | 'closed';
  try {
    const ref = doc(db, 'jobs', safeId);
    const snap = await getDoc(ref);
    const base = {
      title: (job.title || 'Untitled Role').slice(0, 160),
      department: (job.department || 'General').slice(0, 100),
      location: (job.location || 'Remote').slice(0, 120),
      status,
      skillCount: Math.max(0, Math.min(100, job.requiredSkills?.length || 0)),
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, { jobId: safeId, ownerUid: user.uid, ...base, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, base);
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

/** Syncs a compact Candidate summary (no raw resumes or contact PII) to Firestore. */
export async function syncCandidateToCloud(candidate: Candidate): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const safeId = candidate.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (safeId.length < 4) return false;
  const docPath = `candidates/${safeId}`;
  try {
    const ref = doc(db, 'candidates', safeId);
    const snap = await getDoc(ref);
    const base = {
      name: (candidate.name || 'Candidate').slice(0, 120),
      headline: (candidate.headline || 'Candidate Profile').slice(0, 160),
      source: (candidate.source || 'Direct').slice(0, 80),
      experienceYears: Math.max(0, Math.min(60, Number(candidate.totalExperienceYears) || 0)),
      skillCount: Math.max(0, Math.min(100, candidate.skills?.length || 0)),
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, { candidateId: safeId, ownerUid: user.uid, ...base, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, base);
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

/** Syncs a compact Offer status summary (no signature image blobs) to Firestore. */
export async function syncOfferToCloud(offer: Offer): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const safeId = offer.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (safeId.length < 4) return false;
  const docPath = `offers/${safeId}`;
  try {
    const ref = doc(db, 'offers', safeId);
    const snap = await getDoc(ref);
    const base = {
      jobTitle: (offer.jobTitle || 'Role').slice(0, 160),
      candidateName: (offer.candidateName || 'Candidate').slice(0, 120),
      status: offer.status,
      currency: (offer.currency || 'INR').slice(0, 8).toUpperCase(),
      annualCompensation: Math.max(0, Math.min(50000000, Number(offer.annualCompensation) || 0)),
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, { offerId: safeId, ownerUid: user.uid, ...base, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, base);
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

/** Quota-conscious explicit sync of bounded job, candidate, and offer summaries to Firestore. */
export async function syncCoreWorkspaceToCloud(input: {
  jobs: Job[];
  candidates: Candidate[];
  offers: Offer[];
}): Promise<{ jobs: number; candidates: number; offers: number }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with a verified Google account first to sync to Cloud Firestore.');
  }
  let jobs = 0;
  let candidates = 0;
  let offers = 0;
  for (const j of input.jobs.slice(0, 20)) {
    if (await syncJobToCloud(j)) jobs += 1;
  }
  for (const c of input.candidates.slice(0, 25)) {
    if (await syncCandidateToCloud(c)) candidates += 1;
  }
  for (const o of input.offers.slice(0, 20)) {
    if (await syncOfferToCloud(o)) offers += 1;
  }
  return { jobs, candidates, offers };
}

/** Syncs a compact panel scorecard summary (weighted score, avg, vote count, consensus) to Firestore. */
export async function syncPanelScorecardToCloud(input: {
  interviewId: string;
  candidateName: string;
  jobTitle: string;
  summary: PanelScorecardSummary;
}): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const safeId = input.interviewId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (safeId.length < 4) return false;
  const docPath = `panelScorecards/${safeId}`;
  try {
    const ref = doc(db, 'panelScorecards', safeId);
    const snap = await getDoc(ref);
    const base = {
      candidateName: (input.candidateName || 'Candidate').slice(0, 120),
      jobTitle: (input.jobTitle || 'Role').slice(0, 160),
      weightedAverageScore: Math.max(0, Math.min(100, Math.round(input.summary.weightedAverageScore ?? 0))),
      overallAverage: Math.max(0, Math.min(5, Number((input.summary.overallAverage || 0).toFixed(1)))),
      totalVotes: Math.max(0, Math.min(100, Math.round(input.summary.totalVotes || 0))),
      consensus: input.summary.consensus,
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, { interviewId: safeId, ownerUid: user.uid, ...base, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, base);
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

/** Syncs per-interview rubric weights (summing to 100%) to Firestore. */
export async function syncPanelWeightsToCloud(
  interviewId: string,
  weights: PanelScorecardRatings
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const total =
    weights.technical +
    weights.problemSolving +
    weights.architecture +
    weights.communication +
    weights.roleAlignment;
  if (total !== 100) return false;
  const safeId = interviewId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (safeId.length < 4) return false;
  const docPath = `panelWeights/${safeId}`;
  try {
    const ref = doc(db, 'panelWeights', safeId);
    const snap = await getDoc(ref);
    const base = {
      technical: weights.technical,
      problemSolving: weights.problemSolving,
      architecture: weights.architecture,
      communication: weights.communication,
      roleAlignment: weights.roleAlignment,
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, { interviewId: safeId, ownerUid: user.uid, ...base, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, base);
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}



