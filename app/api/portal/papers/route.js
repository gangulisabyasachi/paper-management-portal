import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { connectDB } from '@/lib/db';
import Paper from '@/models/Paper';
import PortalUser from '@/models/PortalUser';
import JournalIssue from '@/models/JournalIssue';
import Review from '@/models/Review';
import { verifyPortalSession } from '@/lib/portal/session';
import generatePaperId from '@/lib/portal/paperId';
import { autoAssignReviewers } from '@/lib/portal/autoAssign';
import logActivity from '@/lib/portal/activityLogger';
import { uploadBufferToGridFS } from '@/lib/portal/gridfs';
import { RESTRICTED_COUNTRIES } from '@/lib/portal/countries';
import { sendSubmissionConfirmationEmail } from '@/lib/portal/email';
import { processOverdueIssueReviews } from '@/lib/portal/reviewEvaluation';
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

export async function GET(request) {
  try {
    const session = await verifyPortalSession();
    if (!session?.userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await connectDB();
    await processOverdueIssueReviews();

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const issueId = searchParams.get('issueId');
    const search = searchParams.get('search')?.trim();

    const query = {};

    if (session.role === 'submitter') {
      query.submittedBy = session.userId;
    } else if (session.role === 'reviewer') {
      const assigned = await Review.find({ reviewer: session.userId })
        .select('paper')
        .lean();
      query._id = { $in: assigned.map((r) => r.paper) };
    } else if (session.role === 'editor') {
      const editorIssues = await JournalIssue.find({
        editorInChief: session.userId,
      })
        .select('_id')
        .lean();
      if (editorIssues.length > 0) {
        query.targetIssue = { $in: editorIssues.map((i) => i._id) };
      }
    }

    if (status && status !== 'all') {
      query.status = status;
    }
    if (issueId && issueId !== 'all') {
      query.targetIssue = issueId;
    }
    if (search) {
      query.$or = [
        { paperId: { $regex: search, $options: 'i' } },
        { title: { $regex: search, $options: 'i' } },
        { keywords: { $elemMatch: { $regex: search, $options: 'i' } } },
      ];
    }

    const papers = await Paper.find(query)
      .populate('targetIssue', 'volume issue title status submissionDeadline reviewDeadline')
      .populate('submittedBy', 'name email affiliation')
      .sort({ createdAt: -1 })
      .lean();

    const paperIds = papers.map((p) => p._id);
    const reviews = await Review.find({ paper: { $in: paperIds } })
      .select('paper status deadline recommendation')
      .lean();

    const reviewMap = new Map();
    for (const r of reviews) {
      const pid = r.paper.toString();
      if (!reviewMap.has(pid)) reviewMap.set(pid, []);
      reviewMap.get(pid).push(r);
    }

    const enriched = papers.map((p) => {
      const pReviews = reviewMap.get(p._id.toString()) || [];
      const completedCount = pReviews.filter((r) => r.status === 'completed').length;
      const activeDeadlines = pReviews
        .filter((r) => r.status !== 'completed' && r.status !== 'declined' && r.deadline)
        .map((r) => new Date(r.deadline).getTime());
      const nearestDeadline = activeDeadlines.length
        ? new Date(Math.min(...activeDeadlines))
        : p.targetIssue?.reviewDeadline || null;

      const basePaper =
        session.role === 'reviewer'
          ? {
              ...p,
              authors: [],
              submittedBy: null,
              files: (p.files || []).map((f) => ({
                version: f.version,
                filename: f.filename,
                uploadedAt: f.uploadedAt,
                size: f.size,
              })),
            }
          : p;

      return {
        ...basePaper,
        reviewStats: {
          total: pReviews.length,
          completed: completedCount,
          nearestDeadline,
        },
      };
    });

    return NextResponse.json({ papers: enriched });
  } catch (error) {
    console.error('GET /api/portal/papers error:', error);
    return NextResponse.json(
      { error: 'Failed to load papers.' },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const session = await verifyPortalSession();
    if (!session?.userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!['submitter', 'admin'].includes(session.role)) {
      return NextResponse.json(
        { error: 'Only submitters can submit new manuscripts.' },
        { status: 403 }
      );
    }

    const contentType = request.headers.get('content-type') || '';
    let title = '';
    let abstract = '';
    let keywordsRaw = '';
    let mainAuthorInput = {};
    let coAuthorsRaw = [];
    let targetIssueId = '';
    let uploadedFileMeta = null;
    let formFile = null;
    let screeningToken = '';

    if (contentType.includes('application/json')) {
      const body = await request.json();
      title = (body?.title || '').toString().trim();
      abstract = (body?.abstract || '').toString().trim();
      keywordsRaw = (body?.keywords || '').toString();
      mainAuthorInput = body?.mainAuthor || {};
      coAuthorsRaw = Array.isArray(body?.coAuthors) ? body.coAuthors : [];
      targetIssueId = (body?.targetIssueId || '').toString().trim();
      uploadedFileMeta = body?.uploadedFile || null;
      screeningToken = (body?.screeningToken || '').toString().trim();
    } else {
      const formData = await request.formData();
      title = formData.get('title')?.toString().trim() || '';
      abstract = formData.get('abstract')?.toString().trim() || '';
      keywordsRaw = formData.get('keywords')?.toString() || '';
      try {
        mainAuthorInput = JSON.parse(formData.get('mainAuthor')?.toString() || '{}') || {};
      } catch {
        mainAuthorInput = {};
      }
      try {
        coAuthorsRaw = JSON.parse(formData.get('coAuthors')?.toString() || '[]') || [];
      } catch {
        coAuthorsRaw = [];
      }
      targetIssueId = formData.get('targetIssueId')?.toString().trim() || '';
      formFile = formData.get('file');
      screeningToken = formData.get('screeningToken')?.toString().trim() || '';
    }

    if (!screeningToken) {
      return NextResponse.json(
        { error: 'Manuscript must pass AI (≤ 5%) and Plagiarism (≤ 7%) screening before submission.' },
        { status: 403 }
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
        { error: 'Invalid or failed AI/Plagiarism screening token. Please re-run CHECK AI AND PLAGIARISM.' },
        { status: 403 }
      );
    }

    if (!title || !abstract || !targetIssueId || (!uploadedFileMeta && !formFile)) {
      return NextResponse.json(
        { error: 'Title, abstract, target issue, and manuscript (.doc/.docx) are required.' },
        { status: 400 }
      );
    }

    const abstractWordCount = abstract.split(/\s+/).filter(Boolean).length;
    if (abstractWordCount < 150 || abstractWordCount > 250) {
      return NextResponse.json(
        { error: `Abstract must be between 150 and 250 words (received ${abstractWordCount} words).` },
        { status: 400 }
      );
    }

    const parsedKeywords = keywordsRaw
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
    if (parsedKeywords.length === 0 || parsedKeywords.length > 5) {
      return NextResponse.json(
        { error: `Please provide between 1 and 5 keywords (received ${parsedKeywords.length}).` },
        { status: 400 }
      );
    }

    if (coAuthorsRaw.length > 2) {
      return NextResponse.json(
        { error: 'A maximum of 2 co-authors can be added.' },
        { status: 400 }
      );
    }

    if (formFile) {
      if (typeof formFile === 'string' || !isAcceptedDocName(formFile.name)) {
        return NextResponse.json(
          { error: 'Only Word manuscript files (.doc or .docx) are accepted.' },
          { status: 400 }
        );
      }
      if (formFile.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: 'Manuscript file must be 10 MB or smaller.' },
          { status: 400 }
        );
      }
    } else if (uploadedFileMeta) {
      if (!isAcceptedDocName(uploadedFileMeta.filename || uploadedFileMeta.originalName)) {
        return NextResponse.json(
          { error: 'Only Word manuscript files (.doc or .docx) are accepted.' },
          { status: 400 }
        );
      }
      if (Number(uploadedFileMeta.size) > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: 'Manuscript file must be 10 MB or smaller.' },
          { status: 400 }
        );
      }
    }

    await connectDB();
    await processOverdueIssueReviews();

    const issue = await JournalIssue.findById(targetIssueId);
    if (!issue) {
      return NextResponse.json(
        { error: 'Selected journal issue was not found.' },
        { status: 404 }
      );
    }
    if (issue.status !== 'open') {
      return NextResponse.json(
        { error: 'This journal issue is no longer accepting submissions.' },
        { status: 400 }
      );
    }
    if (issue.submissionDeadline && new Date(issue.submissionDeadline) < new Date()) {
      return NextResponse.json(
        { error: 'The submission deadline for this issue has passed.' },
        { status: 400 }
      );
    }
    if (issue.publishedDate) {
      const hardCutoff = new Date(
        new Date(issue.publishedDate).getTime() - 15 * 24 * 60 * 60 * 1000
      );
      if (new Date() > hardCutoff) {
        return NextResponse.json(
          {
            error:
              'Submissions are closed (within 15 days of the issue publishing date).',
          },
          { status: 400 }
        );
      }
    }

    const submitter = await PortalUser.findById(session.userId);
    if (!submitter) {
      return NextResponse.json({ error: 'Submitter account not found.' }, { status: 404 });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const isValidPhone = (code, digits) =>
      code === '+91' ? /^\d{10}$/.test(digits) : /^\d{6,15}$/.test(digits);

    const mainAuthor = {
      name: (mainAuthorInput.name ?? submitter.name ?? '').toString().trim(),
      email: (mainAuthorInput.email ?? submitter.email ?? '').toString().trim().toLowerCase(),
      phoneCountry: (mainAuthorInput.phoneCountry ?? submitter.phoneCountry ?? 'India (+91)').toString().trim(),
      phoneCode: (mainAuthorInput.phoneCode ?? submitter.phoneCode ?? '+91').toString().trim(),
      phone: (mainAuthorInput.phone ?? '').toString().replace(/\D/g, '').trim(),
      nationality: (mainAuthorInput.nationality ?? '').toString().trim(),
      academicDesignation: (mainAuthorInput.academicDesignation ?? '').toString().trim(),
      affiliation: (mainAuthorInput.affiliation ?? submitter.affiliation ?? '').toString().trim(),
    };

    if (
      !mainAuthor.name ||
      !mainAuthor.email ||
      !mainAuthor.phoneCountry ||
      !mainAuthor.phoneCode ||
      !mainAuthor.phone ||
      !mainAuthor.nationality ||
      !mainAuthor.academicDesignation ||
      !mainAuthor.affiliation
    ) {
      return NextResponse.json(
        {
          error:
            'Main author details require Name, Email, Country & Mobile Number, Nationality, Academic Designation, and Institution Name.',
        },
        { status: 400 }
      );
    }
    if (RESTRICTED_COUNTRIES.has(mainAuthor.nationality.toLowerCase())) {
      return NextResponse.json(
        { error: `Submissions from ${mainAuthor.nationality} are not accepted.` },
        { status: 400 }
      );
    }
    if (!emailRegex.test(mainAuthor.email)) {
      return NextResponse.json(
        { error: 'Please provide a valid email address for the main author.' },
        { status: 400 }
      );
    }
    if (!isValidPhone(mainAuthor.phoneCode, mainAuthor.phone)) {
      return NextResponse.json(
        {
          error:
            mainAuthor.phoneCode === '+91'
              ? 'Main author mobile number must be exactly 10 digits for India (+91).'
              : 'Main author mobile number must be 6 to 15 digits.',
        },
        { status: 400 }
      );
    }

    const coAuthors = [];
    for (let i = 0; i < coAuthorsRaw.length; i++) {
      const a = coAuthorsRaw[i] || {};
      const normalized = {
        name: (a.name || '').toString().trim(),
        email: (a.email || '').toString().trim().toLowerCase(),
        phoneCountry: (a.phoneCountry || 'India (+91)').toString().trim(),
        phoneCode: (a.phoneCode || '+91').toString().trim(),
        phone: (a.phone || '').toString().replace(/\D/g, '').trim(),
        nationality: (a.nationality || '').toString().trim(),
        academicDesignation: (a.academicDesignation || '').toString().trim(),
        affiliation: (a.affiliation || '').toString().trim(),
      };
      if (
        !normalized.name ||
        !normalized.email ||
        !normalized.phoneCountry ||
        !normalized.phoneCode ||
        !normalized.phone ||
        !normalized.nationality ||
        !normalized.academicDesignation ||
        !normalized.affiliation
      ) {
        return NextResponse.json(
          {
            error: `Co-Author #${i + 1} requires Name, Email, Country & Mobile Number, Nationality, Academic Designation, and Institution Name.`,
          },
          { status: 400 }
        );
      }
      if (RESTRICTED_COUNTRIES.has(normalized.nationality.toLowerCase())) {
        return NextResponse.json(
          { error: `Submissions from ${normalized.nationality} are not accepted.` },
          { status: 400 }
        );
      }
      if (!emailRegex.test(normalized.email)) {
        return NextResponse.json(
          { error: `Co-Author #${i + 1} has an invalid email address.` },
          { status: 400 }
        );
      }
      if (!isValidPhone(normalized.phoneCode, normalized.phone)) {
        return NextResponse.json(
          {
            error:
              normalized.phoneCode === '+91'
                ? `Co-Author #${i + 1} mobile number must be exactly 10 digits for India (+91).`
                : `Co-Author #${i + 1} mobile number must be 6 to 15 digits.`,
          },
          { status: 400 }
        );
      }
      coAuthors.push(normalized);
    }

    let profileUpdated = false;
    if (!submitter.phone && mainAuthor.phone) {
      submitter.phone = mainAuthor.phone;
      submitter.phoneCountry = mainAuthor.phoneCountry;
      submitter.phoneCode = mainAuthor.phoneCode;
      profileUpdated = true;
    }
    if (!submitter.academicDesignation && mainAuthor.academicDesignation) {
      submitter.academicDesignation = mainAuthor.academicDesignation;
      profileUpdated = true;
    }
    if (!submitter.affiliation && mainAuthor.affiliation) {
      submitter.affiliation = mainAuthor.affiliation;
      profileUpdated = true;
    }
    if (profileUpdated) {
      await submitter.save();
    }

    const keywords = keywordsRaw
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    const paperId = await generatePaperId();

    let fileEntry;
    if (uploadedFileMeta) {
      const sourceName = uploadedFileMeta.filename || uploadedFileMeta.originalName || 'manuscript.docx';
      const ext = sourceName.toLowerCase().endsWith('.doc.zip')
        ? '.doc.zip'
        : sourceName.toLowerCase().endsWith('.docx')
          ? '.docx'
          : '.doc';
      fileEntry = {
        version: 1,
        filename: `${paperId}_v1${ext}`,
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
      const ext = formFile.name.toLowerCase().endsWith('.docx') ? '.docx' : '.doc';
      const filename = `${paperId}_v1${ext}`;
      const mimeType =
        ext === '.docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/msword';
      const buffer = Buffer.from(await formFile.arrayBuffer());
      const gridFsId = await uploadBufferToGridFS(buffer, filename, mimeType);
      fileEntry = {
        version: 1,
        filename,
        originalName: formFile.name,
        mimeType,
        uploadedAt: new Date(),
        size: formFile.size,
        storage: 'gridfs',
        gridFsId,
      };
    }

    const authors = [mainAuthor, ...coAuthors];
    const effectiveNationality =
      mainAuthor.nationality.toLowerCase() === 'india' ||
      mainAuthor.nationality.toLowerCase() === 'indian'
        ? 'Indian'
        : 'Foreign';

    const paper = await Paper.create({
      paperId,
      title,
      abstract,
      keywords,
      authors,
      effectiveNationality,
      submittedBy: submitter._id,
      targetIssue: issue._id,
      status: 'submitted',
      files: [fileEntry],
      currentVersion: 1,
      aiScore: Number(screeningPayload.aiPercentage),
      aiFlagged: false,
      plagiarismScore: Number(screeningPayload.plagiarismPercentage),
      plagiarismFlagged: false,
    });

    const headerList = await headers();
    const ipAddress =
      headerList.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';

    await logActivity({
      userId: submitter._id,
      action: 'PAPER_SUBMITTED',
      targetModel: 'Paper',
      targetId: paper._id,
      details: {
        paperId: paper.paperId,
        title: paper.title,
        issue: issue.title || `Vol ${issue.volume} Issue ${issue.issue}`,
        storage: fileEntry.storage,
      },
      ipAddress,
    });

    let assignedReviewers = [];
    try {
      assignedReviewers = await autoAssignReviewers(paper._id.toString(), null, submitter._id);
    } catch (assignErr) {
      console.error('Auto-assign warning:', assignErr);
    }

    const populated = await Paper.findById(paper._id)
      .populate('targetIssue', 'volume issue title')
      .lean();

    // Send submission confirmation email (non-blocking warning on failure)
    try {
      const recipients = Array.from(
        new Set(
          [mainAuthor.email, submitter.email, ...coAuthors.map((a) => a.email)].filter(Boolean)
        )
      );
      await sendSubmissionConfirmationEmail({
        to: recipients,
        name: mainAuthor.name || submitter.name,
        paperId: paper.paperId,
        title: paper.title,
        issueLabel:
          issue.title || `WISDOM Journal Vol ${issue.volume} Issue ${issue.issue}`,
      });
    } catch (emailErr) {
      console.warn('Submission confirmation email warning:', emailErr?.message);
    }

    return NextResponse.json(
      {
        paper: populated,
        assignedReviewersCount: assignedReviewers.length,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/portal/papers error:', error);
    return NextResponse.json(
      { error: 'Failed to submit paper. Please try again.' },
      { status: 500 }
    );
  }
}
