// §5.1 cases: a case is a separate record, never an order status
// (ROADMAP §2.6).
export const CASE_TYPES = [
  'buyer_issue',
  'seller_no_show',
  'buyer_no_show',
  'stripe_dispute',
] as const;
export type CaseType = (typeof CASE_TYPES)[number];

export const CASE_STATUSES = ['open', 'resolved'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
