import React, {useContext, useEffect, useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {ClaimStatus, type AIRiskLevel, type Claim} from '../types';
import StatusBadge from '../components/StatusBadge';
import ClaimCard from '../components/ClaimCard';
import AIRiskBadge from '../components/AIRiskBadge';
import AIAssessmentPanel from '../components/AIAssessmentPanel';
import {isUnauthenticatedError, useClaimsApi} from '../api/useClaimsApi';
import type {ClaimFilters} from '../api/claims.api';
import {getErrorMessage, isUnauthorizedError} from '../api/http';
import {AuthContext} from '../context';
import {allowedNextStatuses} from '../utils/claimStatus';

const RISK_LEVELS: AIRiskLevel[] = ['Low', 'Medium', 'High'];

// One page for both roles. Claimants see their own claims and can file new ones (the server
// only returns their own). Adjusters see every claim, can filter, and can move a claim along
// the status workflow.
const Claims = () => {
  const navigate = useNavigate();
  const [claims, setClaims] = useState<Claim[]>([]);
  const [expandedClaimId, setExpandedClaimId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState<ClaimFilters>({});
  // Bumped to ask for a fresh list without changing the filters.
  const [reloadCount, setReloadCount] = useState(0);
  const {getClaims, getDocumentUrl, updateStatus} = useClaimsApi();
  const {currentUser, logout} = useContext(AuthContext);
  const isAdjuster = currentUser?.role === 'adjuster';

  // Loads the list whenever the filters change or a reload is asked for. If the filters change
  // again before the answer arrives, the older answer is ignored so it cannot replace a newer one.
  useEffect(() => {
    let isCancelled = false;
    const fetchClaims = async () => {
      try {
        const response = await getClaims(filters);
        if (!isCancelled) setClaims(response);
      } catch (err) {
        if (isCancelled) return;
        if (isUnauthenticatedError(err)) {
          navigate('/login');
          return;
        }
        // An expired session is already handled: the app has gone to the sign-in page.
        if (isUnauthorizedError(err)) return;
        setError(getErrorMessage(err, 'Could not load claims. Please try again.'));
      }
    };
    fetchClaims();
    return () => {
      isCancelled = true;
    };
  }, [getClaims, filters, navigate, reloadCount]);

  const changeFilter = (name: keyof ClaimFilters, value: string) => {
    setError('');
    setFilters((current) => ({...current, [name]: value}));
  };

  // The server returns the updated claim, which replaces its row. If the change is refused
  // (for example another adjuster moved the claim first: 409), the message is shown and the
  // list is reloaded so the current status is visible.
  const changeStatus = async (claimId: string, status: string) => {
    setError('');
    try {
      const updated: Claim = await updateStatus(claimId, status);
      setClaims((current) => current.map((claim) => (claim._id === claimId ? updated : claim)));
    } catch (err) {
      if (isUnauthorizedError(err)) return;
      setError(getErrorMessage(err, 'Could not change the status. Please try again.'));
      setReloadCount((count) => count + 1);
    }
  };

  // The tab is opened during the click, while the browser still counts it as the user's action,
  // so popup blockers allow it. Its link back to this page is cut (noopener) before it is
  // pointed at the document's short-lived URL.
  const openDocument = async (claimId: string) => {
    setError('');
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    try {
      const url = await getDocumentUrl(claimId);
      if (tab) tab.location.href = url;
      else window.open(url, '_blank', 'noopener');
    } catch (err) {
      tab?.close();
      setError(getErrorMessage(err, 'Could not open the document. Please try again.'));
    }
  };

  const columnCount = isAdjuster ? 9 : 8;

  return (
    <main className='claims-page'>
      <nav className='claims-nav'>
        <a className='claims-brand' href='#'>
          Claims Intake
        </a>
        <div className='claims-user'>
          <p className='claims-user-email'>{currentUser?.email ?? 'Unknown user'}</p>
          <button type='button' className='claims-logout' onClick={logout}>
            Sign out
          </button>
        </div>
      </nav>
      <div className='claims-header'>
        <h1>{isAdjuster ? 'All Claims' : 'My Claims'}</h1>
        {isAdjuster ? null : (
          <button type='button' className='btn btn-secondary' onClick={() => navigate('/claims/new')}>
            + New claim
          </button>
        )}
      </div>
      <div className='claims-cards'>
        <ClaimCard text='Total claims' number={claims.length} />
        <ClaimCard text='Approved' number={claims.filter((claim) => claim.status === ClaimStatus.APPROVED).length} />
        <ClaimCard text='Pending review' number={claims.filter((claim) => claim.status === ClaimStatus.PENDING).length} />
      </div>
      {isAdjuster ? (
        <div className='claims-filters'>
          <div className='form-field'>
            <label className='form-label' htmlFor='status-filter'>
              Status
            </label>
            <select id='status-filter' className='form-select' value={filters.status ?? ''} onChange={(e) => changeFilter('status', e.target.value)}>
              <option value=''>All</option>
              {Object.values(ClaimStatus).map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </div>
          <div className='form-field'>
            <label className='form-label' htmlFor='risk-filter'>
              AI risk
            </label>
            <select id='risk-filter' className='form-select' value={filters.riskLevel ?? ''} onChange={(e) => changeFilter('riskLevel', e.target.value)}>
              <option value=''>All</option>
              {RISK_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}
      {error ? (
        <p className='form-error' role='alert'>
          {error}
        </p>
      ) : null}
      <div className='claims-table-shell'>
        <table className='claims-table'>
          <thead>
            <tr>
              <th>Policy</th>
              <th>Claimant</th>
              <th>Type</th>
              <th>Filed</th>
              <th>Description</th>
              <th>Status</th>
              <th>Document</th>
              <th>AI Risk</th>
              {isAdjuster ? <th>Action</th> : null}
            </tr>
          </thead>
          <tbody>
            {claims.map((claim) => {
              const claimKey = claim._id ?? claim.policyNumber;
              const isExpanded = claim._id ? expandedClaimId === claim._id : false;
              const nextStatuses = allowedNextStatuses(claim.status);

              return (
                <React.Fragment key={claimKey}>
                  <tr>
                    <td>{claim.policyNumber}</td>
                    <td>{claim.claimantName}</td>
                    <td>{claim.claimType}</td>
                    <td>{new Date(claim.incidentDate).toLocaleDateString()}</td>
                    <td>{claim.description}</td>
                    <td>
                      <StatusBadge status={claim.status} />
                    </td>
                    <td>
                      {claim.documentKey && claim._id ? (
                        <button type='button' className='btn btn-secondary' onClick={() => openDocument(claim._id!)}>
                          View
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <AIRiskBadge
                        riskLevel={claim.aiAssessment?.riskLevel}
                        onClick={
                          claim.aiAssessment && claim._id
                            ? () => setExpandedClaimId((current) => (current === claim._id ? null : (claim._id ?? null)))
                            : undefined
                        }
                      />
                    </td>
                    {isAdjuster ? (
                      <td>
                        {claim._id && nextStatuses.length > 0 ? (
                          <select
                            className='form-select'
                            aria-label={`Change the status of policy ${claim.policyNumber}`}
                            value=''
                            onChange={(e) => changeStatus(claim._id!, e.target.value)}
                          >
                            <option value='' disabled>
                              Move to…
                            </option>
                            {nextStatuses.map((status) => (
                              <option key={status} value={status}>
                                {status}
                              </option>
                            ))}
                          </select>
                        ) : (
                          '—'
                        )}
                      </td>
                    ) : null}
                  </tr>
                  {isExpanded && claim.aiAssessment ? (
                    <tr>
                      <td colSpan={columnCount}>
                        <AIAssessmentPanel assessment={claim.aiAssessment} />
                      </td>
                    </tr>
                  ) : null}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
};

export default Claims;
