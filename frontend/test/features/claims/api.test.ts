import {describe, it, expect, vi, afterEach} from 'vitest';
import {http} from '../../../src/shared/api/http';
import {getClaims, updateStatus} from '../../../src/features/claims/api';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('claims api', () => {
  it('getClaims sends only the filters that are set, as query parameters', async () => {
    const get = vi.spyOn(http, 'get').mockResolvedValue({data: []});

    await getClaims({status: 'In review', riskLevel: ''}, 2);
    await getClaims();

    expect(get).toHaveBeenNthCalledWith(1, '/claims', {params: {status: 'In review', page: 2}});
    expect(get).toHaveBeenNthCalledWith(2, '/claims', {params: {page: 1}});
  });

  it('updateStatus patches the claim and returns the updated claim', async () => {
    const patch = vi.spyOn(http, 'patch').mockResolvedValue({data: {_id: 'c1', status: 'In review'}});

    const updated = await updateStatus('c1', 'In review');

    expect(patch).toHaveBeenCalledWith('/claims/c1/status', {status: 'In review'});
    expect(updated).toEqual({_id: 'c1', status: 'In review'});
  });
});
