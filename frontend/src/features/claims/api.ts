import {http} from '../../shared/api/http';
import type {ClaimType, DescriptionHints, ClaimPage, ClaimStats} from './types';
import type {NewClaimRequest} from './schemas';

const claimPath = (id: string) => `/claims/${encodeURIComponent(id)}`;

export interface ClaimFilters {
  status?: string;
  riskLevel?: string;
}

// Only filters that are set become query parameters, so "All" sends none.
export const getClaims = async (filters: ClaimFilters = {}, page = 1): Promise<ClaimPage> => {
  const params = {...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)), page};
  const response = await http.get('/claims', {params});
  return response.data;
};

export const getClaimStats = async (): Promise<ClaimStats> => {
  const response = await http.get('/claims/stats');
  return response.data;
};

export const getClaimById = async (id: string) => {
  const response = await http.get(claimPath(id));
  return response.data;
};

export const createClaim = async (claim: NewClaimRequest) => {
  const response = await http.post('/claims', claim);
  return response.data;
};

export const getUploadUrl = async (fileName: string, fileType: string) => {
  const response = await http.post('/claims/upload-url', {fileName, fileType});
  return response.data;
};

// A link to the claim's document that works for five minutes.
export const getDocumentUrl = async (id: string): Promise<string> => {
  const response = await http.get<{url: string}>(`${claimPath(id)}/document-url`);
  return response.data.url;
};

export const updateStatus = async (id: string, status: string) => {
  const response = await http.patch(`${claimPath(id)}/status`, {status});
  return response.data;
};

export const checkDescriptionCompleteness = async (
  description: string,
  claimType: ClaimType,
  incidentDate: string,
): Promise<DescriptionHints> => {
  const response = await http.post('/claims/check-description', {description, claimType, incidentDate});
  return response.data;
};
