import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Review from '@/models/Review';
import { verifyPortalSession } from '@/lib/portal/session';
import { autoAssignReviewers } from '@/lib/portal/autoAssign';
import logActivity from '@/lib/portal/activityLogger';

export async function POST(request, { params }) {
  try {
    const session = await verifyPortalSession();
    if (!session?.userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json();
    const response = body?.response;

    if (!['accepted', 'declined'].includes(response)) {
      return NextResponse.json(
        { error: 'Response must be accepted or declined.' },
        { status: 400 }
      );
    }

    await connectDB();
    const review = await Review.findById(id).populate('paper', 'paperId');
    if (!review) {
      return NextResponse.json({ error: 'Review assignment not found.' }, { status: 404 });
    }

    if (review.reviewer.toString() !== session.userId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (response === 'accepted' && review.paper?._id) {
      const alreadyAcceptedCount = await Review.countDocuments({
        paper: review.paper._id,
        _id: { $ne: review._id },
        status: { $in: ['accepted', 'in_progress', 'completed'] },
      });
      if (alreadyAcceptedCount >= 2) {
        await Review.findByIdAndDelete(review._id);
        return NextResponse.json(
          {
            error:
              'Two reviewers have already accepted this manuscript. This assignment is no longer needed.',
          },
          { status: 409 }
        );
      }
    }

    review.status = response;
    if (response === 'accepted') {
      review.deadline = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    }
    await review.save();

    let cancelledPendingCount = 0;
    if (response === 'accepted' && review.paper?._id) {
      const acceptedCount = await Review.countDocuments({
        paper: review.paper._id,
        status: { $in: ['accepted', 'in_progress', 'completed'] },
      });
      if (acceptedCount >= 2) {
        const delRes = await Review.deleteMany({
          paper: review.paper._id,
          status: 'pending',
        });
        cancelledPendingCount = delRes.deletedCount || 0;
        if (cancelledPendingCount > 0) {
          await logActivity({
            userId: session.userId,
            action: 'REVIEW_SLOTS_FILLED',
            targetModel: 'Paper',
            targetId: review.paper._id,
            details: {
              paperId: review.paper?.paperId,
              acceptedCount,
              removedPendingCount: cancelledPendingCount,
            },
          });
        }
      }
    }

    await logActivity({
      userId: session.userId,
      action: response === 'accepted' ? 'REVIEW_ACCEPTED' : 'REVIEW_DECLINED',
      targetModel: 'Paper',
      targetId: review.paper?._id,
      details: { paperId: review.paper?.paperId },
    });

    // If declined, automatically try to assign 1 replacement reviewer
    let replacementAssigned = [];
    if (response === 'declined' && review.paper?._id) {
      try {
        replacementAssigned = await autoAssignReviewers(
          review.paper._id.toString(),
          1,
          null
        );
      } catch (err) {
        console.error('Replacement auto-assign warning:', err);
      }
    }

    return NextResponse.json({
      review,
      replacementAssignedCount: replacementAssigned.length,
      cancelledPendingCount,
    });
  } catch (error) {
    console.error('POST /api/portal/reviews/[id]/respond error:', error);
    return NextResponse.json(
      { error: 'Failed to update assignment status.' },
      { status: 500 }
    );
  }
}
