// « My shipments »: the shipments the viewer coordinates, or that carry one of their requests.
import { describe, expect, it } from 'vitest';
import type { ShipmentView } from '@/server/dal/world';
import { isMyShipment } from './view-helpers';

const view = (coordinatorId: string | null, requesters: string[]) =>
  ({ s: { coordinatorId }, requests: requesters.map((requestedById) => ({ requestedById })) }) as unknown as Pick<ShipmentView, 's' | 'requests'>;

describe('isMyShipment', () => {
  it('coordinator or requester, nobody else', () => {
    expect(isMyShipment(view('me', []), 'me')).toBe(true);
    expect(isMyShipment(view('other', ['x', 'me']), 'me')).toBe(true);
    expect(isMyShipment(view(null, ['x']), 'me')).toBe(false);
  });
});
