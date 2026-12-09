import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { verifyPortalSession } from '@/lib/portal/session';
import {
  screenManuscriptText,
  signScreeningToken,
  AI_MAX_PERCENT,
  PLAGIARISM_MAX_PERCENT,
} from '@/lib/portal/screening';

export async function POST(request) {
  try {
    const session = await verifyPortalSession();
    if (!session?.userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!['submitter', 'admin'].includes(session.role)) {
      return NextResponse.json(
        { error: 'Only submitters can screen manuscripts.' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const text = (body?.text || '').toString().trim();
    const fileHash = (body?.fileHash || '').toString().trim();
    const fileName = (body?.fileName || '').toString().trim();

    if (!text || text.split(/\s+/).length < 25) {
      return NextResponse.json(
        { error: 'Manuscript text is too short to screen (minimum 25 words required).' },
        { status: 400 }
      );
    }

    if (!fileHash) {
      return NextResponse.json(
        { error: 'File fingerprint (hash) is required.' },
        { status: 400 }
      );
    }

    await connectDB();

    const result = await screenManuscriptText(text);

    let screeningToken = null;
    if (result.passed) {
      screeningToken = await signScreeningToken({
        userId: session.userId,
        fileHash,
        fileName,
        aiPercentage: result.aiPercentage,
        plagiarismPercentage: result.plagiarismPercentage,
        passed: true,
      });
    }

    return NextResponse.json({
      ...result,
      aiCap: AI_MAX_PERCENT,
      plagiarismCap: PLAGIARISM_MAX_PERCENT,
      screeningToken,
    });
  } catch (error) {
    console.error('POST /api/portal/screen-manuscript error:', error);
    return NextResponse.json(
      { error: 'Failed to screen manuscript. Please try again.' },
      { status: 500 }
    );
  }
}
