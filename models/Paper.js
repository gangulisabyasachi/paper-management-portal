import mongoose from 'mongoose';

const AuthorSubSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phoneCountry: { type: String, default: 'India (+91)', trim: true },
    phoneCode: { type: String, default: '+91', trim: true },
    phone: { type: String, required: true, trim: true },
    nationality: { type: String, default: 'Indian', trim: true },
    academicDesignation: { type: String, required: true, trim: true },
    affiliation: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const FileSubSchema = new mongoose.Schema(
  {
    version: { type: Number },
    filename: { type: String },
    originalName: { type: String },
    mimeType: { type: String },
    uploadedAt: { type: Date, default: Date.now },
    size: { type: Number },
    storage: {
      type: String,
      enum: ['cloudinary', 'gridfs', 'local'],
      default: 'cloudinary',
    },
    url: { type: String },
    publicId: { type: String },
    gridFsId: { type: mongoose.Schema.Types.ObjectId },
  },
  { _id: false }
);

const PaperSchema = new mongoose.Schema(
  {
    paperId: {
      type: String,
      required: [true, 'Paper ID is required'],
      unique: true,
    },
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
    },
    abstract: {
      type: String,
      required: [true, 'Abstract is required'],
      trim: true,
    },
    keywords: [
      {
        type: String,
        trim: true,
      },
    ],
    authors: [AuthorSubSchema],
    effectiveNationality: {
      type: String,
      enum: ['Indian', 'Foreign'],
      default: 'Indian',
    },
    submittedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PortalUser',
      required: [true, 'Submitter is required'],
    },
    targetIssue: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalIssue',
      required: [true, 'Target issue is required'],
    },
    status: {
      type: String,
      enum: [
        'submitted',
        'under_review',
        'revisions_requested',
        'revised',
        'accepted',
        'rejected',
        'withdrawn',
        'apc_expired',
      ],
      default: 'submitted',
    },
    files: [FileSubSchema],
    currentVersion: {
      type: Number,
      default: 1,
    },
    decisionLetter: {
      type: String,
      trim: true,
    },
    decisionDate: {
      type: Date,
    },
    plagiarismScore: {
      type: Number,
    },
    plagiarismFlagged: {
      type: Boolean,
      default: false,
    },
    aiScore: {
      type: Number,
    },
    aiFlagged: {
      type: Boolean,
      default: false,
    },
    apcPaid: {
      type: Boolean,
      default: false,
    },
    apcPaidAt: {
      type: Date,
    },
    hardcopyOrderedCount: {
      type: Number,
      default: 0,
    },
    filesDeleted: {
      type: Boolean,
      default: false,
    },
    filesDeletedAt: {
      type: Date,
      default: null,
    },
    finalReviewScore: {
      type: Number,
      default: null,
    },
    pendingEditorialApproval: {
      type: Boolean,
      default: false,
    },
    suggestedDecision: {
      type: String,
      enum: ['accept', 'minor_revisions', 'major_revisions', 'reject', null],
      default: null,
    },
    revisionType: {
      type: String,
      enum: ['minor', 'major', null],
      default: null,
    },
    revisionDeadline: {
      type: Date,
      default: null,
    },
    lastApcReminderAt: {
      type: Date,
      default: null,
    },
    apcExpiredAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

PaperSchema.index({ submittedBy: 1 });
PaperSchema.index({ targetIssue: 1 });
PaperSchema.index({ status: 1 });

/**
 * Generate a sequential paperId in the format WISDOM-YYYY-NNNN.
 * Finds the latest paper for the current year and increments the counter.
 */
PaperSchema.statics.generatePaperId = async function () {
  const year = new Date().getFullYear();
  const prefix = `WISDOM-${year}-`;

  const latest = await this.findOne({ paperId: { $regex: `^${prefix}` } })
    .sort({ paperId: -1 })
    .select('paperId')
    .lean();

  let nextNum = 1;
  if (latest) {
    const currentNum = parseInt(latest.paperId.split('-')[2], 10);
    nextNum = currentNum + 1;
  }

  return `${prefix}${String(nextNum).padStart(4, '0')}`;
};

const Paper =
  mongoose.models.Paper || mongoose.model('Paper', PaperSchema);

export default Paper;
