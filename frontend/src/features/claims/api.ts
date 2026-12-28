import {http} from '../../shared/api/http';
import type {Claim, ClaimType, DescriptionHints} from './types';

const authHeaders = (token: string) => ({
  headers: {
    Authorization: `Bearer ${token}`,
  },
});

const claimPath = (id: string) => `/claims/${encodeURIComponent(id)}`;

export interface ClaimFilters {
  status?: string;
  riskLevel?: string;
}

// Only filters that are set become query parameters, so "All" sends none.
export const getClaims = async (token: string, filters: ClaimFilters = {}) => {
  const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
  const response = await http.get('/claims', {...authHeaders(token), params});
  return response.data;
};

export const getClaimById = async (id: string, token: string) => {
  const response = await http.get(claimPath(id), authHeaders(token));
  return response.data;
};

export const createClaim = async (claim: Claim, token: string) => {
  const response = await http.post('/claims', claim, authHeaders(token));
  return response.data;
};

export const getUploadUrl = async (fileName: string, fileType: string, token: string) => {
  const response = await http.post('/claims/upload-url', {fileName, fileType}, authHeaders(token));
  return response.data;
};

// A link to the claim's document that works for five minutes.
export const getDocumentUrl = async (id: string, token: string): Promise<string> => {
  const response = await http.get<{url: string}>(`${claimPath(id)}/document-url`, authHeaders(token));
  return response.data.url;
};

export const updateStatus = async (id: string, status: string, token: string) => {
  const response = await http.patch(`${claimPath(id)}/status`, {status}, authHeaders(token));
  return response.data;
};

export const checkDescriptionCompleteness = async (
  description: string,
  claimType: ClaimType,
  incidentDate: string,
  token: string,
): Promise<DescriptionHints> => {
  const response = await http.post('/claims/check-description', {description, claimType, incidentDate}, authHeaders(token));
  return response.data;
};
