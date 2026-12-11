import { connectDB } from '@/lib/db';
import Paper from '@/models/Paper';
import Review from '@/models/Review';
import JournalIssue from '@/models/JournalIssue';
import PortalUser from '@/models/PortalUser';
import ActivityLog from '@/models/ActivityLog';
import { getSuggestedRecommendation } from './reviewRubric';
import {
  sendDecisionEmail,
  sendEditorApprovalNeededEmail,
} from './email';

const FIFTEEN_DAYS_MS = 15 * 24 * 60 * 60 * 1000;

export function getHardReviewDeadline(issue) {
  if (!issue?.publishedDate) return null;
  return new Date(new Date(issue.publishedDate).getTime() - FIFTEEN_DAYS_MS);
}

export function getAuthorEmailRecipients(paper) {
  const list = (paper?.authors || []).map((a) => a?.email).filter(Boolean);
  if (paper?.submittedBy?.email) list.push(paper.submittedBy.email);
  return Array.from(new Set(list));
}

function getReviewNumericTotal(review) {
  if (typeof review.totalScore === 'number' && Number.isFinite(review.totalScore)) {
    return review.totalScore;
  }
  const s = review.scores || {};
  const vals = Object.values(s).filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (vals.length === 0) return null;
  if (vals.length <= 5) {
    // Legacy 5-criteria (out of 50) scaled to 100
    const sum = vals.reduce((a, b) => a + b, 0);
    return Math.round((sum / (vals.length * 10)) * 100);
  }
  return vals.reduce((a, b) => a + b, 0);
}

/**
 * Evaluate completed reviews for a paper.
 * Triggers when all non-declined reviewers have completed OR when the issue's
 * hard deadline (publishedDate - 15 days) has passed and >= 1 review is completed.
 */
export async function evaluatePaperReviews(paperId, { forceDeadline = false } = {}) {
  await connectDB();

  const paper = await Paper.findById(paperId)
    .populate('submittedBy', 'name email')
    .populate({
      path: 'targetIssue',
      select: 'volume issue title publishedDate editorInChief',
      populate: { path: 'editorInChief', select: 'name email' },
    });

  if (!paper) return { evaluated: false, reason: 'not_found' };

  if (
    ['accepted', 'rejected', 'revisions_requested', 'withdrawn'].includes(paper.status) ||
    paper.pendingEditorialApproval
  ) {
    return { evaluated: false, reason: 'already_decided_or_pending' };
  }

  const reviews = await Review.find({ paper: paper._id }).lean();
  const activeReviews = reviews.filter((r) => r.status !== 'declined');
  const completedReviews = reviews.filter((r) => r.status === 'completed');

  if (completedReviews.length === 0) {
    return { evaluated: false, reason: 'no_completed_reviews' };
  }

  const allCompleted =
    activeReviews.length > 0 &&
    activeReviews.every((r) => r.status === 'completed');

  const hardDeadline = getHardReviewDeadline(paper.targetIssue);
  const hardDeadlinePassed = hardDeadline ? new Date() >= hardDeadline : false;

  if (!allCompleted && !hardDeadlinePassed && !forceDeadline) {
    return { evaluated: false, reason: 'waiting_for_remaining_reviews' };
  }

  const numericTotals = completedReviews
    .map(getReviewNumericTotal)
    .filter((v) => typeof v === 'number' && Number.isFinite(v));

  if (numericTotals.length === 0) {
    return { evaluated: false, reason: 'no_numeric_scores' };
  }

  const sum = numericTotals.reduce((a, b) => a + b, 0);
  const finalScore = Math.round((sum / numericTotals.length) * 10) / 10;
  const band = getSuggestedRecommendation(finalScore);

  const recipients = getAuthorEmailRecipients(paper);
  const mainAuthorName =
    paper.authors?.[0]?.name || paper.submittedBy?.name || 'Author';

  if (band === 'accept') {
    paper.status = 'accepted';
    paper.decisionDate = new Date();
    paper.finalReviewScore = finalScore;
    paper.suggestedDecision = 'accept';
    paper.pendingEditorialApproval = false;
    paper.revisionType = null;
    if (!paper.decisionLetter) {
      paper.decisionLetter = `Your manuscript has been automatically accepted based on an average peer-review score of ${finalScore} / 100 across ${numericTotals.length} completed review(s).`;
    }
    await paper.save();

    await ActivityLog.create({
      user: paper.submittedBy?._id || paper.submittedBy,
      action: 'PAPER_AUTO_ACCEPTED',
      targetModel: 'Paper',
      targetId: paper._id,
      details: {
        paperId: paper.paperId,
        finalScore,
        completedCount: numericTotals.length,
      },
    });

    if (recipients.length > 0) {
      await sendDecisionEmail({
        to: recipients,
        name: mainAuthorName,
        paperId: paper.paperId,
        title: paper.title,
        decision: 'accepted',
        decisionLetter: paper.decisionLetter,
        finalScore,
      }).catch((err) => console.warn('Auto-accept email warning:', err?.message));
    }

    return { evaluated: true, decision: 'accepted', finalScore };
  }

  if (band === 'reject') {
    paper.status = 'rejected';
    paper.decisionDate = new Date();
    paper.finalReviewScore = finalScore;
    paper.suggestedDecision = 'reject';
    paper.pendingEditorialApproval = false;
    paper.revisionType = null;
    if (!paper.decisionLetter) {
      paper.decisionLetter = `Your manuscript was not accepted for publication based on an average peer-review score of ${finalScore} / 100 across ${numericTotals.length} completed review(s).`;
    }
    await paper.save();

    await ActivityLog.create({
      user: paper.submittedBy?._id || paper.submittedBy,
      action: 'PAPER_AUTO_REJECTED',
      targetModel: 'Paper',
      targetId: paper._id,
      details: {
        paperId: paper.paperId,
        finalScore,
        completedCount: numericTotals.length,
      },
    });

    if (recipients.length > 0) {
      await sendDecisionEmail({
        to: recipients,
        name: mainAuthorName,
        paperId: paper.paperId,
        title: paper.title,
        decision: 'rejected',
        decisionLetter: paper.decisionLetter,
        finalScore,
      }).catch((err) => console.warn('Auto-reject email warning:', err?.message));
    }

    return { evaluated: true, decision: 'rejected', finalScore };
  }

  // Minor Revision (70-84) or Major Revision (50-69) -> send to Editor for approval
  const revisionType = band === 'minor_revisions' ? 'minor' : 'major';
  const suggestedLabel =
    revisionType === 'minor' ? 'Minor Revision' : 'Major Revision';

  paper.finalReviewScore = finalScore;
  paper.suggestedDecision = band;
  paper.revisionType = revisionType;
  paper.pendingEditorialApproval = true;
  await paper.save();

  await ActivityLog.create({
    user: paper.submittedBy?._id || paper.submittedBy,
    action: 'PAPER_PENDING_EDITORIAL_APPROVAL',
    targetModel: 'Paper',
    targetId: paper._id,
    details: {
      paperId: paper.paperId,
      finalScore,
      suggestedDecision: band,
      completedCount: numericTotals.length,
    },
  });

  // Notify Editor-in-Chief or editorial desk
  let editorEmail = paper.targetIssue?.editorInChief?.email;
  let editorName = paper.targetIssue?.editorInChief?.name;
  if (!editorEmail) {
    const fallbackEditor = await PortalUser.findOne({
      role: 'editor',
      status: 'active',
    })
      .select('name email')
      .lean();
    editorEmail = fallbackEditor?.email || 'editorial@wisdomj.in';
    editorName = fallbackEditor?.name || 'Editorial Board';
  }

  const editorRecipients = Array.from(
    new Set(
      [
        'ganguli.sabyasachi2705@gmail.com',
        'prithwishganguli@gmail.com',
        editorEmail,
      ].filter(Boolean)
    )
  );

  await sendEditorApprovalNeededEmail({
    to: editorRecipients,
    editorName: editorName || 'Editorial Board',
    paperId: paper.paperId,
    paperMongoId: paper._id.toString(),
    title: paper.title,
    finalScore,
    suggestedLabel,
  }).catch((err) => console.warn('Editor approval email warning:', err?.message));

  return { evaluated: true, decision: 'pending_editorial_approval', finalScore, band };
}

/**
 * Evaluate any papers whose issue hard deadline (publishedDate - 15 days) has passed
 * and which have at least 1 completed review waiting on unresponsive reviewers.
 */
export async function processOverdueIssueReviews() {
  try {
    await connectDB();
    const cutoffThreshold = new Date(Date.now() + FIFTEEN_DAYS_MS);
    const overdueIssues = await JournalIssue.find({
      publishedDate: { $ne: null, $lte: cutoffThreshold },
    })
      .select('_id')
      .lean();

    if (overdueIssues.length === 0) return 0;

    const issueIds = overdueIssues.map((i) => i._id);
    const candidatePapers = await Paper.find({
      targetIssue: { $in: issueIds },
      status: { $in: ['submitted', 'under_review', 'revised'] },
      pendingEditorialApproval: { $ne: true },
    })
      .select('_id')
      .lean();

    let count = 0;
    for (const p of candidatePapers) {
      const res = await evaluatePaperReviews(p._id);
      if (res.evaluated) count += 1;
    }
    return count;
  } catch (err) {
    console.warn('processOverdueIssueReviews warning:', err?.message);
    return 0;
  }
}
