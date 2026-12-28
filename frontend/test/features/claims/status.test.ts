import {describe, it, expect} from 'vitest';
import {allowedNextStatuses} from '../../../src/features/claims/status';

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

describe('allowedNextStatuses for unknown input', () => {
  it.each(['Closed', '', 'constructor', 'In Review'])('allowedNextStatuses returns [] for an unknown status (%j)', (status) => {
    expect(allowedNextStatuses(status)).toEqual([]);
  });
});
