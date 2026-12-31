import {useEffect, useState} from 'react';
import {keepPreviousData, useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {useSession} from '../auth/useSession';
import {
  checkDescriptionCompleteness,
  createClaim,
  getClaims,
  getClaimStats,
  getDocumentUrl,
  getUploadUrl,
  updateStatus,
  type ClaimFilters,
} from './api';
import type {NewClaimValues} from './schemas';
import type {ClaimType, DescriptionHints} from './types';

export const MIN_HINT_CHARACTERS = 50;
const HINT_DEBOUNCE_MS = 800;

export const claimKeys = {
  all: ['claims'] as const,
  list: (userId: string | undefined, filters: ClaimFilters, page: number) => ['claims', userId, 'list', filters, page] as const,
  stats: (userId: string | undefined) => ['claims', userId, 'stats'] as const,
};

const useUserId = () => useSession().data?.id;

export const useClaims = (filters: ClaimFilters, page: number) => {
  const userId = useUserId();
  return useQuery({
    queryKey: claimKeys.list(userId, filters, page),
    queryFn: () => getClaims(filters, page),
    placeholderData: keepPreviousData,
  });
};

export const useClaimStats = () => {
  const userId = useUserId();
  return useQuery({queryKey: claimKeys.stats(userId), queryFn: getClaimStats});
};

// Refreshes on failure too: a 409 means the list on screen is out of date.
export const useUpdateStatus = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({id, status}: {id: string; status: string}) => updateStatus(id, status),
    onSettled: () => client.invalidateQueries({queryKey: claimKeys.all}),
  });
};

const uploadDocument = async (file: File): Promise<string> => {
  const {uploadUrl, key} = await getUploadUrl(file.name, file.type);
  if (!uploadUrl) throw new Error('Failed to get pre-signed URL');

  const response = await fetch(uploadUrl, {method: 'PUT', headers: {'Content-Type': file.type}, body: file});
  if (!response.ok) throw new Error(`Failed to upload file to S3: ${response.statusText}`);
  return key;
};

export const useCreateClaim = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({claim, file}: {claim: NewClaimValues; file: File | null}) => {
      const documentKey = file ? await uploadDocument(file) : undefined;
      const created = await createClaim({...claim, documentKey});
      if (!created?._id) throw new Error('The claim could not be saved');
      return created;
    },
    onSuccess: () => client.invalidateQueries({queryKey: claimKeys.all}),
  });
};

export const useDocumentUrl = () => useMutation({mutationFn: getDocumentUrl});

interface HintsInput {
  description: string;
  claimType: ClaimType;
  incidentDate: string;
}

export const useDescriptionHints = ({description, claimType, incidentDate}: HintsInput) => {
  const userId = useUserId();
  const text = description.trim();
  const [input, setInput] = useState<HintsInput>({description: '', claimType, incidentDate});

  useEffect(() => {
    const timeout = setTimeout(() => setInput({description: text, claimType, incidentDate}), HINT_DEBOUNCE_MS);
    return () => clearTimeout(timeout);
  }, [text, claimType, incidentDate]);

  const isLongEnough = text.length >= MIN_HINT_CHARACTERS;
  // Not under claimKeys.all: refreshing the claims must not call the AI again.
  const query = useQuery({
    queryKey: ['hints', userId, input],
    queryFn: (): Promise<DescriptionHints> => checkDescriptionCompleteness(input.description, input.claimType, input.incidentDate),
    enabled: isLongEnough && input.description.length >= MIN_HINT_CHARACTERS,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    retry: false,
  });

  return {hints: isLongEnough ? (query.data ?? null) : null, isLoading: isLongEnough && query.isFetching};
};
