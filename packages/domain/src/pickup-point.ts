export const PICKUP_POINT_STATUSES = ['proposed', 'approved', 'inactive'] as const;
export type PickupPointStatus = (typeof PICKUP_POINT_STATUSES)[number];

// Founder-managed point lifecycle (TB.3). A proposed point is either approved
// (with recorded permission evidence) or deactivated (refused); an approved
// point can be deactivated when the permission no longer holds.
const PICKUP_POINT_TRANSITIONS: Readonly<
  Record<PickupPointStatus, readonly PickupPointStatus[]>
> = {
  proposed: ['approved', 'inactive'],
  approved: ['inactive'],
  inactive: [],
};

export function canTransitionPickupPoint(
  from: PickupPointStatus,
  to: PickupPointStatus,
): boolean {
  return PICKUP_POINT_TRANSITIONS[from].includes(to);
}
