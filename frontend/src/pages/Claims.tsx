import React, {useEffect} from 'react';
import type {Claim} from '../types';
import StatusBadge from '../components/StatusBadge';
import {useNavigate} from 'react-router-dom';
import ClaimCard from '../components/ClaimCard';
import {isUnauthenticatedError, useClaimsApi} from '../api/useClaimsApi';
import {useContext} from 'react';
import {AuthContext} from '../context';
import AIRiskBadge from '../components/AIRiskBadge';
import AIAssessmentPanel from '../components/AIAssessmentPanel';
import {getErrorMessage} from '../api/http';

const Claims = () => {
  const navigate = useNavigate();
  const [claims, setClaims] = React.useState<Claim[]>([]);
  const [expandedClaimId, setExpandedClaimId] = React.useState<string | null>(null);
  const [error, setError] = React.useState('');
  const {getClaims, getDocumentUrl} = useClaimsApi();
  const {currentUser, logout} = useContext(AuthContext);

  useEffect(() => {
    const fetchClaims = async () => {
      try {
        const response = await getClaims();
        setClaims(response);
      } catch (error) {
        if (isUnauthenticatedError(error)) {
          navigate('/login');
          return;
        }
        setError(getErrorMessage(error, 'Could not load claims. Please try again.'));
      }
    };
    fetchClaims();
  }, [getClaims, navigate]);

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

  return (
    <main className='claims-page'>
      <nav className='claims-nav'>
        <a className='claims-brand' href='#'>
          Claims Intake
        </a>
        <div className='claims-user'>
          <p className='claims-user-email'>{currentUser?.email ?? 'Unknown user'}</p>
          <button
            type='button'
            className='claims-logout'
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            Sign out
          </button>
        </div>
      </nav>
      <div className='claims-header'>
        <h1>All Claims</h1>
        <button type='button' className='btn btn-secondary' onClick={() => navigate('/claims/new')}>
          + New claim
        </button>
      </div>
      <div className='claims-cards'>
        <ClaimCard text='Total claims' number={claims.length} />
        <ClaimCard text='Approved' number={claims.filter((claim) => claim.status === 'Approved').length} />
        <ClaimCard text='Pending review' number={claims.filter((claim) => claim.status === 'Pending').length} />
      </div>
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
            </tr>
          </thead>
          <tbody>
            {claims.map((claim) => {
              const claimKey = claim._id ?? claim.policyNumber;
              const isExpanded = claim._id ? expandedClaimId === claim._id : false;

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
                  </tr>
                  {isExpanded && claim.aiAssessment ? (
                    <tr>
                      <td colSpan={8}>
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
