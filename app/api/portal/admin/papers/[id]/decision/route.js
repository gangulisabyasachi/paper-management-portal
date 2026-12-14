import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Paper from '@/models/Paper';
import PortalUser from '@/models/PortalUser';
import { verifyPortalSession } from '@/lib/portal/session';
import logActivity from '@/lib/portal/activityLogger';
import { sendDecisionEmail } from '@/lib/portal/email';
import { getHardReviewDeadline } from '@/lib/portal/reviewEvaluation';

export async function POST(request, { params }) {
  try {
    const session = await verifyPortalSession();
    if (!session?.userId || !['admin', 'editor'].includes(session.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await params;
    const body = await request.json();
    const decision = body?.decision;
    const decisionLetter = body?.decisionLetter?.toString().trim() || '';

    if (!['accepted', 'rejected', 'revisions_requested'].includes(decision)) {
      return NextResponse.json(
        { error: 'Decision must be accepted, rejected, or revisions_requested.' },
        { status: 400 }
      );
    }

    await connectDB();
    const paper = await Paper.findById(id)
      .populate('submittedBy', 'name email')
      .populate('targetIssue', 'publishedDate');
    if (!paper) {
      return NextResponse.json({ error: 'Paper not found.' }, { status: 404 });
    }

    const previousStatus = paper.status;
    paper.status = decision;
    paper.decisionLetter = decisionLetter;
    paper.decisionDate = new Date();
    paper.pendingEditorialApproval = false;

    if (decision === 'accepted') {
      paper.apcExpiredAt = null;
      paper.lastApcReminderAt = null;
      if (body?.markApcPaid) {
        paper.apcPaid = true;
        paper.apcPaidAt = new Date();
      }
    }

    if (decision === 'revisions_requested') {
      const revType =
        body?.revisionType === 'minor' || body?.revisionType === 'major'
          ? body.revisionType
          : paper.revisionType || 'minor';
      paper.revisionType = revType;
      const hardDeadline = getHardReviewDeadline(paper.targetIssue);
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      paper.revisionDeadline =
        hardDeadline && hardDeadline.getTime() + sevenDaysMs > Date.now()
          ? new Date(hardDeadline.getTime() + sevenDaysMs)
          : new Date(Date.now() + sevenDaysMs);
    }

    await paper.save();

    await logActivity({
      userId: session.userId,
      action: 'DECISION_MADE',
      targetModel: 'Paper',
      targetId: paper._id,
      details: {
        paperId: paper.paperId,
        from: previousStatus,
        decision,
      },
    });

    try {
      const recipients = Array.from(
        new Set(
          [
            paper.submittedBy?.email,
            ...(paper.authors || []).map((a) => a.email),
          ].filter(Boolean)
        )
      );
      await sendDecisionEmail({
        to: recipients,
        name: paper.submittedBy?.name || paper.authors?.[0]?.name,
        paperId: paper.paperId,
        title: paper.title,
        decision,
        decisionLetter,
        revisionType: paper.revisionType,
        revisionDeadline: paper.revisionDeadline,
        finalScore: paper.finalReviewScore,
      });
    } catch (emailErr) {
      console.warn('Decision email warning:', emailErr?.message);
    }

    return NextResponse.json({ paper });
  } catch (error) {
    console.error('POST /api/portal/admin/papers/[id]/decision error:', error);
    return NextResponse.json(
      { error: 'Failed to record editorial decision.' },
      { status: 500 }
    );
  }
}
