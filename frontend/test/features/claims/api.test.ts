import {describe, it, expect, vi, afterEach} from 'vitest';
import {http} from '../../../src/shared/api/http';
import {getClaims, updateStatus} from '../../../src/features/claims/api';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('claims.api', () => {
  it('getClaims sends only the filters that are set, as query parameters', async () => {
    const get = vi.spyOn(http, 'get').mockResolvedValue({data: []});

    await getClaims('t', {status: 'In review', riskLevel: ''});
    await getClaims('t');

    expect(get).toHaveBeenNthCalledWith(1, '/claims', {headers: {Authorization: 'Bearer t'}, params: {status: 'In review'}});
    expect(get).toHaveBeenNthCalledWith(2, '/claims', {headers: {Authorization: 'Bearer t'}, params: {}});
  });

  it('updateStatus patches the claim and returns the updated claim', async () => {
    const patch = vi.spyOn(http, 'patch').mockResolvedValue({data: {_id: 'c1', status: 'In review'}});

    const updated = await updateStatus('c1', 'In review', 't');

    expect(patch).toHaveBeenCalledWith('/claims/c1/status', {status: 'In review'}, {headers: {Authorization: 'Bearer t'}});
    expect(updated).toEqual({_id: 'c1', status: 'In review'});
  });
});
