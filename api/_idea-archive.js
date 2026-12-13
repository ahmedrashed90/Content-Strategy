// Archive («أرشيف الأفكار») logic shared by /api/inspirations?action=archive-ideas and the QA script.
// «Archive» in the dashboard is the review decision «مرفوض» (button «رفض ونقل للأرشيف»).
// This writes exactly the same fields as that button (site/app.js, saveReviewDecision) and, like it,
// NEVER touches the Marketing task link (marketingTaskId / marketingTaskNo / ...), so tasks are unaffected.

export const ARCHIVE_STATUS = 'مرفوض';

// Returns the Firestore changes for archiving one asset, or { skip: reason } when it must not be touched.
export function archiveChangesFor(asset, isoTime, actor = 'api') {
  if (!asset || typeof asset !== 'object') return { skip: 'notFound' };
  if (asset.source !== 'claude') return { skip: 'protected' };
  if (asset.reviewStatus === ARCHIVE_STATUS) return { skip: 'alreadyArchived' };
  // Same guard as the dashboard: an unconfirmed task creation must be resolved first.
  if (asset.integrationRequestKey && !asset.marketingTaskId) return { skip: 'pendingAssignment' };
  const history = [...(Array.isArray(asset.reviewHistory) ? asset.reviewHistory : []).slice(-49),
    { status: ARCHIVE_STATUS, at: isoTime, reviewedByUid: actor }];
  return {
    changes: {
      reviewStatus: ARCHIVE_STATUS,
      reviewNotes: '',
      reviewedAt: isoTime,
      reviewedByUid: actor,
      reviewHistory: history,
      creativeApprovedAt: null,
      approvedCarMode: '',
      approvedVehicles: [],
    },
  };
}
