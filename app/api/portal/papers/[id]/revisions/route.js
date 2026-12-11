import { NextResponse } from 'next/server';
import path from 'path';
import fs from 'fs/promises';
import { connectDB } from '@/lib/db';
import Paper from '@/models/Paper';
import Review from '@/models/Review';
import JournalIssue from '@/models/JournalIssue';
import { verifyPortalSession } from '@/lib/portal/session';
import logActivity from '@/lib/portal/activityLogger';
import { uploadBufferToGridFS, deleteFromGridFS } from '@/lib/portal/gridfs';
import { deleteCloudinaryRaw } from '@/lib/portal/cloudinary';
import { autoAssignReviewers } from '@/lib/portal/autoAssign';
import { sendReviewerAssignedEmail } from '@/lib/portal/email';
import { getHardReviewDeadline } from '@/lib/portal/reviewEvaluation';
import {
  verifyScreeningToken,
  AI_MAX_PERCENT,
  PLAGIARISM_MAX_PERCENT,
} from '@/lib/portal/screening';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

function isAcceptedDocName(name = '') {
  const lower = name.toLowerCase();
  return (
    lower.endsWith('.docx') ||
    lower.endsWith('.doc') ||
    lower.endsWith('.doc.zip')
  );
}

export async function POST(request, { params }) {
  try {
    const session = await verifyPortalSession();
    if (!session?.userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    await connectDB();

    const paper = await Paper.findById(id);
    if (!paper) {
      return NextResponse.json({ error: 'Paper not found.' }, { status: 404 });
    }

    if (paper.submittedBy.toString() !== session.userId) {
      return NextResponse.json(
        { error: 'Only the submitting author can upload revisions.' },
        { status: 403 }
      );
    }

    if (paper.status !== 'revisions_requested') {
      return NextResponse.json(
        { error: 'Revisions can only be uploaded when revisions are requested.' },
        { status: 400 }
      );
    }

    if (paper.revisionDeadline && new Date() > new Date(paper.revisionDeadline)) {
      return NextResponse.json(
        {
          error:
            'The 7-day revision upload deadline has passed. Please contact the editorial office.',
        },
        { status: 400 }
      );
    }

    const contentType = request.headers.get('content-type') || '';
    const newVersion = (paper.currentVersion || 1) + 1;
    let fileEntry;
    let screeningToken = '';
    let body = null;
    let formData = null;

    if (contentType.includes('application/json')) {
      body = await request.json();
      screeningToken = (body?.screeningToken || '').toString().trim();
    } else {
      formData = await request.formData();
      screeningToken = formData.get('screeningToken')?.toString().trim() || '';
    }

    if (!screeningToken) {
      return NextResponse.json(
        {
          error: `Revised manuscript must pass AI (≤ ${AI_MAX_PERCENT}%) and Plagiarism (≤ ${PLAGIARISM_MAX_PERCENT}%) screening before upload.`,
        },
        { status: 400 }
      );
    }

    const screeningPayload = await verifyScreeningToken(screeningToken);
    if (
      !screeningPayload ||
      screeningPayload.userId !== session.userId ||
      !screeningPayload.passed ||
      Number(screeningPayload.aiPercentage) > AI_MAX_PERCENT ||
      Number(screeningPayload.plagiarismPercentage) > PLAGIARISM_MAX_PERCENT
    ) {
      return NextResponse.json(
        {
          error:
            'Invalid or failed AI/Plagiarism screening token. Please re-run CHECK AI AND PLAGIARISM.',
        },
        { status: 400 }
      );
    }

    if (body) {
      const uploadedFileMeta = body?.uploadedFile;
      if (
        !uploadedFileMeta ||
        !isAcceptedDocName(uploadedFileMeta.filename || uploadedFileMeta.originalName)
      ) {
        return NextResponse.json(
          { error: 'Please upload a valid .doc or .docx file.' },
          { status: 400 }
        );
      }
      if (Number(uploadedFileMeta.size) > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: 'Revised manuscript must be 10 MB or smaller.' },
          { status: 400 }
        );
      }

      const sourceName =
        uploadedFileMeta.filename || uploadedFileMeta.originalName || 'revision.docx';
      const ext = sourceName.toLowerCase().endsWith('.doc.zip')
        ? '.doc.zip'
        : sourceName.toLowerCase().endsWith('.docx')
          ? '.docx'
          : '.doc';

      fileEntry = {
        version: newVersion,
        filename: `${paper.paperId}_v${newVersion}${ext}`,
        originalName: uploadedFileMeta.originalName || sourceName,
        mimeType: uploadedFileMeta.mimeType,
        uploadedAt: new Date(),
        size: Number(uploadedFileMeta.size) || 0,
        storage: uploadedFileMeta.storage || 'cloudinary',
        url: uploadedFileMeta.url,
        publicId: uploadedFileMeta.publicId,
        gridFsId: uploadedFileMeta.gridFsId,
      };
    } else {
      const file = formData.get('file');

      if (!file || typeof file === 'string' || !isAcceptedDocName(file.name)) {
        return NextResponse.json(
          { error: 'Please upload a valid .doc or .docx file.' },
          { status: 400 }
        );
      }

      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: 'Revised manuscript must be 10 MB or smaller.' },
          { status: 400 }
        );
      }

      const ext = file.name.toLowerCase().endsWith('.docx') ? '.docx' : '.doc';
      const filename = `${paper.paperId}_v${newVersion}${ext}`;
      const mimeType =
        ext === '.docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/msword';
      const buffer = Buffer.from(await file.arrayBuffer());
      const gridFsId = await uploadBufferToGridFS(buffer, filename, mimeType);

      fileEntry = {
        version: newVersion,
        filename,
        originalName: file.name,
        mimeType,
        uploadedAt: new Date(),
        size: file.size,
        storage: 'gridfs',
        gridFsId,
      };
    }

    // Immediately delete old stored manuscript file(s) and overwrite with the new revision
    for (const oldFile of paper.files || []) {
      if (oldFile.storage === 'cloudinary' && oldFile.publicId) {
        await deleteCloudinaryRaw(oldFile.publicId);
      } else if (oldFile.storage === 'gridfs' && oldFile.gridFsId) {
        await deleteFromGridFS(oldFile.gridFsId);
      } else if (oldFile.filename) {
        const safeOld = path.basename(oldFile.filename);
        await fs
          .unlink(path.join(process.cwd(), 'uploads', 'papers', safeOld))
          .catch(() => {});
      }
    }

    paper.currentVersion = newVersion;
    paper.files = [fileEntry];
    paper.filesDeleted = false;
    paper.filesDeletedAt = null;
    paper.aiScore = Number(screeningPayload.aiPercentage);
    paper.aiFlagged = false;
    paper.plagiarismScore = Number(screeningPayload.plagiarismPercentage);
    paper.plagiarismFlagged = false;
    paper.status = 'revised';
    paper.finalReviewScore = null;
    paper.suggestedDecision = null;
    paper.pendingEditorialApproval = false;
    await paper.save();

    // Re-open / re-send to reviewers with REVISION tag
    const issue = paper.targetIssue
      ? await JournalIssue.findById(paper.targetIssue).lean()
      : null;
    const hardDeadline = getHardReviewDeadline(issue);
    const nextDeadline =
      hardDeadline && hardDeadline > new Date()
        ? hardDeadline
        : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

    const existingReviews = await Review.find({
      paper: paper._id,
      status: { $ne: 'declined' },
    }).populate('reviewer', 'name email');

    if (existingReviews.length > 0) {
      for (const rev of existingReviews) {
        rev.status = 'pending';
        rev.isRevision = true;
        rev.revisionRound = (rev.revisionRound || 0) + 1;
        rev.scores = undefined;
        rev.totalScore = undefined;
        rev.suggestedRecommendation = undefined;
        rev.overallRecommendation = undefined;
        rev.recommendation = undefined;
        rev.strengths = '';
        rev.weaknesses = '';
        rev.suggestions = '';
        rev.confidentialComments = '';
        rev.commentsToAuthor = '';
        rev.completedAt = null;
        rev.assignedAt = new Date();
        rev.deadline = nextDeadline;
        await rev.save();
      }

      await Promise.allSettled(
        existingReviews
          .filter((rev) => rev.reviewer?.email)
          .map((rev) =>
            sendReviewerAssignedEmail({
              to: rev.reviewer.email,
              name: rev.reviewer.name,
              paperId: paper.paperId,
              title: paper.title,
              deadline: nextDeadline,
              isRevision: true,
            })
          )
      ).catch((err) => console.warn('Revision reviewer email warning:', err?.message));
    } else {
      const assignedIds = await autoAssignReviewers(paper._id.toString(), null, null);
      if (assignedIds.length > 0) {
        await Review.updateMany(
          { paper: paper._id, reviewer: { $in: assignedIds } },
          { $set: { isRevision: true, revisionRound: 1 } }
        );
      }
    }

    await logActivity({
      userId: session.userId,
      action: 'REVISION_UPLOADED',
      targetModel: 'Paper',
      targetId: paper._id,
      details: {
        paperId: paper.paperId,
        version: newVersion,
        filename: fileEntry.filename,
        storage: fileEntry.storage,
      },
    });

    return NextResponse.json({ paper });
  } catch (error) {
    console.error('POST /api/portal/papers/[id]/revisions error:', error);
    return NextResponse.json(
      { error: 'Failed to upload revised manuscript.' },
      { status: 500 }
    );
  }
}
