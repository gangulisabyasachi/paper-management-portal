import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Review from '@/models/Review';
import Discussion from '@/models/Discussion';
import '@/models/Paper';
import '@/models/JournalIssue';
import '@/models/PortalUser';
import { verifyPortalSession } from '@/lib/portal/session';
import logActivity from '@/lib/portal/activityLogger';
import {
  REVIEW_CRITERIA,
  MAX_REVIEW_WORDS,
  countWords,
  computeTotalScore,
  getSuggestedRecommendation,
} from '@/lib/portal/reviewRubric';
import { evaluatePaperReviews } from '@/lib/portal/reviewEvaluation';

export async function GET(request, { params }) {
  try {
    const session = await verifyPortalSession();
    if (!session?.userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    await connectDB();

    const review = await Review.findById(id)
      .populate({
        path: 'paper',
        select:
          'paperId title abstract keywords status currentVersion files.version files.filename files.uploadedAt filesDeleted targetIssue createdAt updatedAt',
        populate: {
          path: 'targetIssue',
          select: 'volume issue title',
        },
      })
      .populate('reviewer', 'name email affiliation')
      .lean();

    if (!review) {
      return NextResponse.json({ error: 'Review not found.' }, { status: 404 });
    }

    const isOwner = review.reviewer?._id?.toString() === session.userId;
    if (!isOwner && !['admin', 'editor'].includes(session.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const discussion = await Discussion.findOne({ paper: review.paper?._id })
      .populate('messages.author', 'name email role')
      .lean();

    return NextResponse.json({
      review,
      discussion: discussion || { paper: review.paper?._id, messages: [] },
    });
  } catch (error) {
    console.error('GET /api/portal/reviews/[id] error:', error);
    return NextResponse.json(
      { error: 'Failed to load review.' },
      { status: 500 }
    );
  }
}

export async function POST(request, { params }) {
  try {
    const session = await verifyPortalSession();
    if (!session?.userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json();

    await connectDB();
    const review = await Review.findById(id).populate('paper', 'paperId title');
    if (!review) {
      return NextResponse.json({ error: 'Review not found.' }, { status: 404 });
    }

    if (
      review.reviewer.toString() !== session.userId &&
      session.role !== 'admin'
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const {
      scores,
      overallRecommendation,
      strengths,
      weaknesses,
      suggestions,
      confidentialComments,
    } = body || {};

    if (!scores || typeof scores !== 'object') {
      return NextResponse.json(
        { error: 'Evaluation scores for all 10 criteria are required.' },
        { status: 400 }
      );
    }

    const sanitizedScores = {};
    for (const c of REVIEW_CRITERIA) {
      const val = Number(scores[c.key]);
      if (!Number.isFinite(val) || val < 0 || val > 10) {
        return NextResponse.json(
          { error: `Score for "${c.title}" must be between 0 and 10.` },
          { status: 400 }
        );
      }
      sanitizedScores[c.key] = Math.round(val);
    }

    const textFields = [
      { label: 'Strengths of the Manuscript', val: strengths },
      { label: 'Weaknesses of the Manuscript', val: weaknesses },
      { label: 'Suggestions for Improvement', val: suggestions },
      { label: 'Confidential Comments to the Editor', val: confidentialComments },
    ];
    for (const tf of textFields) {
      if (countWords(tf.val) > MAX_REVIEW_WORDS) {
        return NextResponse.json(
          { error: `${tf.label} must not exceed ${MAX_REVIEW_WORDS} words.` },
          { status: 400 }
        );
      }
    }

    const totalScore = computeTotalScore(sanitizedScores);
    const suggestedRecommendation = getSuggestedRecommendation(totalScore);
    const validRecs = ['accept', 'minor_revisions', 'major_revisions', 'reject'];
    const cleanOverallRec = validRecs.includes(overallRecommendation)
      ? overallRecommendation
      : undefined;

    review.scores = sanitizedScores;
    review.totalScore = totalScore;
    review.suggestedRecommendation = suggestedRecommendation;
    review.overallRecommendation = cleanOverallRec;
    // Primary recommendation remains rule-based from totalScore
    review.recommendation = suggestedRecommendation;
    review.strengths = strengths?.toString().trim() || '';
    review.weaknesses = weaknesses?.toString().trim() || '';
    review.suggestions = suggestions?.toString().trim() || '';
    review.confidentialComments = confidentialComments?.toString().trim() || '';
    review.status = 'completed';
    review.completedAt = new Date();
    await review.save();

    await logActivity({
      userId: session.userId,
      action: 'REVIEW_COMPLETED',
      targetModel: 'Paper',
      targetId: review.paper?._id,
      details: {
        paperId: review.paper?.paperId,
        totalScore,
        suggestedRecommendation,
        overallRecommendation: cleanOverallRec || null,
      },
    });

    const evaluation = await evaluatePaperReviews(review.paper?._id);

    // Check if all non-declined reviews on this paper are now completed
    const activeReviews = await Review.find({
      paper: review.paper?._id,
      status: { $ne: 'declined' },
    })
      .select('status')
      .lean();

    const allCompleted =
      activeReviews.length > 0 &&
      activeReviews.every((r) => r.status === 'completed');

    return NextResponse.json({ review, allCompleted, evaluation });
  } catch (error) {
    console.error('POST /api/portal/reviews/[id] error:', error);
    return NextResponse.json(
      { error: 'Failed to submit review.' },
      { status: 500 }
    );
  }
}
