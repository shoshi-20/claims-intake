import {useCallback, useContext, useMemo} from 'react';
import {AuthContext} from '../context';
import {
  checkDescriptionCompleteness as checkDescriptionCompletenessRequest,
  createClaim as createClaimRequest,
  getDocumentUrl as getDocumentUrlRequest,
  getClaims as getClaimsRequest,
  getUploadUrl as getUploadUrlRequest,
  updateStatus as updateStatusRequest,
  type ClaimFilters,
} from './claims.api';
import type {Claim, ClaimType} from '../types';

const UNAUTHENTICATED = 'UNAUTHENTICATED';

export const useClaimsApi = () => {
  const {token} = useContext(AuthContext);

  const requireToken = useCallback(() => {
    if (!token) {
      throw new Error(UNAUTHENTICATED);
    }
    return token;
  }, [token]);

  const getClaims = useCallback((filters?: ClaimFilters) => getClaimsRequest(requireToken(), filters), [requireToken]);

  const createClaim = useCallback((claim: Claim) => createClaimRequest(claim, requireToken()), [requireToken]);

  const getUploadUrl = useCallback((fileName: string, fileType: string) => getUploadUrlRequest(fileName, fileType, requireToken()), [requireToken]);

  const updateStatus = useCallback((id: string, status: string) => updateStatusRequest(id, status, requireToken()), [requireToken]);

  const getDocumentUrl = useCallback((id: string) => getDocumentUrlRequest(id, requireToken()), [requireToken]);

  const checkDescriptionCompleteness = useCallback(
    (description: string, claimType: ClaimType, incidentDate: string) =>
      checkDescriptionCompletenessRequest(description, claimType, incidentDate, requireToken()),
    [requireToken],
  );

  return useMemo(
    () => ({
      getClaims,
      createClaim,
      getUploadUrl,
      getDocumentUrl,
      updateStatus,
      checkDescriptionCompleteness,
    }),
    [getClaims, createClaim, getUploadUrl, getDocumentUrl, updateStatus, checkDescriptionCompleteness],
  );
};

export const isUnauthenticatedError = (error: unknown) => {
  return error instanceof Error && error.message === UNAUTHENTICATED;
};
