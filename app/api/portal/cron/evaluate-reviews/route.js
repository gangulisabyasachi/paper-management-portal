import { NextResponse } from 'next/server';
import { processOverdueIssueReviews } from '@/lib/portal/reviewEvaluation';

export async function GET() {
  try {
    const processedCount = await processOverdueIssueReviews();
    return NextResponse.json({ ok: true, processedCount });
  } catch (error) {
    console.error('GET /api/portal/cron/evaluate-reviews error:', error);
    return NextResponse.json(
      { error: 'Failed to evaluate overdue reviews.' },
      { status: 500 }
    );
  }
}
