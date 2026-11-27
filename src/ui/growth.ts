// What a staffer has banked toward the break, as the final card labels it.
import { levelReady, specialtyReady, type StaffMember } from '../sim/staff.ts';

export type GrowthBadge = 'LEVEL UP + SPECIALTY' | 'LEVEL UP READY' | 'SPECIALTY READY';

export function growthBadge(m: StaffMember): GrowthBadge | null {
  const lv = levelReady(m);
  const sp = specialtyReady(m) != null;
  return lv && sp ? 'LEVEL UP + SPECIALTY' : lv ? 'LEVEL UP READY' : sp ? 'SPECIALTY READY' : null;
}
