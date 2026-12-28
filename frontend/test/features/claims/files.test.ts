import {describe, it, expect} from 'vitest';
import {ACCEPTED_FILE_TYPES, FILE_TYPE_ERROR, FILE_TYPE_NAMES, isAllowedFile} from '../../../src/features/claims/files';

describe('isAllowedFile', () => {
  it('isAllowedFile accepts pdf, jpeg, png and rejects text/html', () => {
    expect(isAllowedFile({type: 'application/pdf'})).toBe(true);
    expect(isAllowedFile({type: 'image/jpeg'})).toBe(true);
    expect(isAllowedFile({type: 'image/png'})).toBe(true);
    expect(isAllowedFile({type: 'text/html'})).toBe(false);
  });

  it.each(['image/svg+xml', 'image/gif', '', 'constructor'])('rejects %j', (type) => {
    expect(isAllowedFile({type})).toBe(false);
  });

  it('gives the file picker the same list', () => {
    expect(ACCEPTED_FILE_TYPES).toBe('application/pdf,image/jpeg,image/png');
  });
});

describe('file type messages', () => {
  it('name every allowed type, from the same table as the check', () => {
    expect(FILE_TYPE_NAMES).toBe('PDF, JPEG, or PNG');
    expect(FILE_TYPE_ERROR).toBe('Only PDF, JPEG, or PNG files can be uploaded');
  });
});
