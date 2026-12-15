import { NextResponse } from 'next/server';
import path from 'path';
import fs from 'fs/promises';
import { connectDB } from '@/lib/db';
import JournalIssue from '@/models/JournalIssue';
import Paper from '@/models/Paper';
import { verifyPortalSession } from '@/lib/portal/session';
import logActivity from '@/lib/portal/activityLogger';
import { deleteCloudinaryRaw } from '@/lib/portal/cloudinary';
import { deleteFromGridFS } from '@/lib/portal/gridfs';

export async function PATCH(request, { params }) {
  try {
    const session = await verifyPortalSession();
    if (!session?.userId || session.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await params;
    const body = await request.json();

    await connectDB();
    const issueDoc = await JournalIssue.findById(id);
    if (!issueDoc) {
      return NextResponse.json({ error: 'Issue not found.' }, { status: 404 });
    }

    if (body.title !== undefined) issueDoc.title = body.title.trim();
    if (body.description !== undefined) issueDoc.description = body.description.trim();
    if (body.status !== undefined) issueDoc.status = body.status;
    if (body.submissionDeadline !== undefined) {
      issueDoc.submissionDeadline = body.submissionDeadline
        ? new Date(body.submissionDeadline)
        : null;
    }
    if (body.publishedDate !== undefined) {
      issueDoc.publishedDate = body.publishedDate
        ? new Date(body.publishedDate)
        : null;
    }
    if (body.reviewDeadline !== undefined) {
      issueDoc.reviewDeadline = body.reviewDeadline
        ? new Date(body.reviewDeadline)
        : issueDoc.publishedDate
          ? new Date(issueDoc.publishedDate.getTime() - 14 * 24 * 60 * 60 * 1000)
          : null;
    } else if (body.publishedDate !== undefined && issueDoc.publishedDate) {
      issueDoc.reviewDeadline = new Date(
        issueDoc.publishedDate.getTime() - 14 * 24 * 60 * 60 * 1000
      );
    }
    if (body.editorInChief !== undefined) {
      issueDoc.editorInChief = body.editorInChief || null;
    }
    if (body.volume !== undefined) issueDoc.volume = Number(body.volume);
    if (body.issue !== undefined) issueDoc.issue = Number(body.issue);

    await issueDoc.save();

    await logActivity({
      userId: session.userId,
      action: 'ISSUE_UPDATED',
      targetModel: 'JournalIssue',
      targetId: issueDoc._id,
      details: { title: issueDoc.title, status: issueDoc.status },
    });

    return NextResponse.json({ issue: issueDoc });
  } catch (error) {
    console.error('PATCH /api/portal/admin/issues/[id] error:', error);
    return NextResponse.json(
      { error: 'Failed to update issue.' },
      { status: 500 }
    );
  }
}

export async function DELETE(request, { params }) {
  try {
    const session = await verifyPortalSession();
    if (!session?.userId || session.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await params;
    await connectDB();

    const issueDoc = await JournalIssue.findById(id);
    if (!issueDoc) {
      return NextResponse.json({ error: 'Issue not found.' }, { status: 404 });
    }

    const papers = await Paper.find({ targetIssue: id });

    if (papers.length === 0) {
      await JournalIssue.findByIdAndDelete(id);

      await logActivity({
        userId: session.userId,
        action: 'ISSUE_DELETED',
        targetModel: 'JournalIssue',
        targetId: id,
        details: { title: issueDoc.title },
      });

      return NextResponse.json({
        success: true,
        deletedIssue: true,
        papersAffected: 0,
        deletedFilesCount: 0,
      });
    }

    let deletedFilesCount = 0;
    const now = new Date();

    for (const paper of papers) {
      for (const f of paper.files || []) {
        if (f.storage === 'cloudinary' && f.publicId) {
          await deleteCloudinaryRaw(f.publicId);
          deletedFilesCount += 1;
        } else if (f.storage === 'gridfs' && f.gridFsId) {
          await deleteFromGridFS(f.gridFsId);
          deletedFilesCount += 1;
        } else if (f.filename) {
          const safeName = path.basename(f.filename);
          const filePath = path.join(process.cwd(), 'uploads', 'papers', safeName);
          await fs.unlink(filePath).catch(() => {});
          deletedFilesCount += 1;
        }
      }

      paper.files = [];
      paper.filesDeleted = true;
      paper.filesDeletedAt = now;
      await paper.save();
    }

    issueDoc.status = 'inactive';
    issueDoc.filesPurged = true;
    issueDoc.filesPurgedAt = now;
    await issueDoc.save();

    await logActivity({
      userId: session.userId,
      action: 'ISSUE_FILES_DELETED',
      targetModel: 'JournalIssue',
      targetId: id,
      details: {
        title: issueDoc.title,
        papersAffected: papers.length,
        deletedFilesCount,
      },
    });

    return NextResponse.json({
      success: true,
      deletedIssue: false,
      papersAffected: papers.length,
      deletedFilesCount,
    });
  } catch (error) {
    console.error('DELETE /api/portal/admin/issues/[id] error:', error);
    return NextResponse.json(
      { error: 'Failed to delete issue.' },
      { status: 500 }
    );
  }
}
