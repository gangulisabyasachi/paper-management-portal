import mongoose from 'mongoose';

const ScoresSubSchema = new mongoose.Schema(
  {
    // New 10-criteria rubric (0-10 each, total 0-100)
    originalityNovelty: { type: Number, min: 0, max: 10 },
    relevanceOfResearch: { type: Number, min: 0, max: 10 },
    clarityOfObjectives: { type: Number, min: 0, max: 10 },
    literatureReview: { type: Number, min: 0, max: 10 },
    researchMethodology: { type: Number, min: 0, max: 10 },
    dataAnalysis: { type: Number, min: 0, max: 10 },
    resultsAndFindings: { type: Number, min: 0, max: 10 },
    discussionAndConclusion: { type: Number, min: 0, max: 10 },
    referencesAndIntegrity: { type: Number, min: 0, max: 10 },
    writingQuality: { type: Number, min: 0, max: 10 },
    // Legacy 5-criteria keys (kept for backward compatibility)
    originality: { type: Number, min: 0, max: 10 },
    methodology: { type: Number, min: 0, max: 10 },
    clarity: { type: Number, min: 0, max: 10 },
    significance: { type: Number, min: 0, max: 10 },
    overall: { type: Number, min: 0, max: 10 },
  },
  { _id: false }
);

const ReviewSchema = new mongoose.Schema(
  {
    paper: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Paper',
      required: [true, 'Paper reference is required'],
    },
    reviewer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PortalUser',
      required: [true, 'Reviewer is required'],
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'declined', 'in_progress', 'completed'],
      default: 'pending',
    },
    scores: ScoresSubSchema,
    totalScore: {
      type: Number,
      min: 0,
      max: 100,
    },
    suggestedRecommendation: {
      type: String,
      enum: ['accept', 'minor_revisions', 'major_revisions', 'reject'],
    },
    overallRecommendation: {
      type: String,
      enum: ['accept', 'minor_revisions', 'major_revisions', 'reject'],
    },
    recommendation: {
      type: String,
      enum: ['accept', 'minor_revisions', 'major_revisions', 'reject'],
    },
    strengths: {
      type: String,
      trim: true,
    },
    weaknesses: {
      type: String,
      trim: true,
    },
    suggestions: {
      type: String,
      trim: true,
    },
    commentsToAuthor: {
      type: String,
      trim: true,
    },
    confidentialComments: {
      type: String,
      trim: true,
    },
    deadline: {
      type: Date,
    },
    assignedAt: {
      type: Date,
      default: Date.now,
    },
    completedAt: {
      type: Date,
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PortalUser',
    },
    isRevision: {
      type: Boolean,
      default: false,
    },
    revisionRound: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

ReviewSchema.index({ paper: 1 });
ReviewSchema.index({ reviewer: 1 });
ReviewSchema.index({ paper: 1, reviewer: 1 });
ReviewSchema.index({ status: 1 });

const Review =
  mongoose.models.Review || mongoose.model('Review', ReviewSchema);

export default Review;
