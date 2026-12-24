import {describe, it, expect} from 'vitest';
import {allowedNextStatuses} from './claimStatus';

describe('allowedNextStatuses', () => {
  it('allowedNextStatuses matches the backend table', () => {
    expect(allowedNextStatuses('Pending')).toEqual(['In review']);
    expect(allowedNextStatuses('In review')).toEqual(['Approved', 'Rejected']);
    expect(allowedNextStatuses('Approved')).toEqual([]);
    expect(allowedNextStatuses('Rejected')).toEqual([]);
  });

  it('returns a copy, so callers cannot change the table', () => {
    allowedNextStatuses('Pending').push('Approved');

    expect(allowedNextStatuses('Pending')).toEqual(['In review']);
  });
});
