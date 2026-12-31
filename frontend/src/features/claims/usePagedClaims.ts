import {useState} from 'react';
import type {ClaimFilters} from './api';
import {useClaims} from './queries';

export const usePagedClaims = (filters: ClaimFilters = {}) => {
  const [page, setPage] = useState(1);
  const {data, error, isPlaceholderData} = useClaims(filters, page);
  const pageCount = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  // A change can empty the last page.
  if (data && !isPlaceholderData && page > pageCount) setPage(pageCount);

  return {claims: data?.items ?? [], error, page, pageCount, setPage};
};
