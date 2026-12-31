import {Fragment, useState, type ReactNode} from 'react';
import {getErrorMessage} from '../../../shared/api/http';
import {useDocumentUrl} from '../queries';
import type {Claim} from '../types';
import AIAssessmentPanel from './AIAssessmentPanel';
import AIRiskBadge from './AIRiskBadge';
import StatusBadge from './StatusBadge';

interface ClaimsTableProps {
  claims: Claim[];
  showAssessment?: boolean;
  renderAction?: (claim: Claim) => ReactNode;
}

const ClaimsTable = ({claims, showAssessment = false, renderAction}: ClaimsTableProps) => {
  const [expandedClaimId, setExpandedClaimId] = useState<string | null>(null);
  const documentUrl = useDocumentUrl();
  const columnCount = 7 + (showAssessment ? 1 : 0) + (renderAction ? 1 : 0);

  // The tab opens during the click so popup blockers allow it; noopener is set before the URL.
  const openDocument = async (claimId: string) => {
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    try {
      const url = await documentUrl.mutateAsync(claimId);
      if (tab) tab.location.href = url;
      else window.open(url, '_blank', 'noopener');
    } catch {
      tab?.close();
    }
  };

  return (
    <>
      {documentUrl.isError ? (
        <p className='form-error' role='alert'>
          {getErrorMessage(documentUrl.error, 'Could not open the document. Please try again.')}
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
              {showAssessment ? <th>AI Risk</th> : null}
              {renderAction ? <th>Action</th> : null}
            </tr>
          </thead>
          <tbody>
            {claims.map((claim) => {
              const isExpanded = expandedClaimId === claim._id;
              return (
                <Fragment key={claim._id}>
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
                      {claim.documentKey ? (
                        <button type='button' className='btn btn-secondary' onClick={() => openDocument(claim._id)}>
                          View
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    {showAssessment ? (
                      <td>
                        <AIRiskBadge
                          riskLevel={claim.aiAssessment?.riskLevel}
                          onClick={claim.aiAssessment ? () => setExpandedClaimId(isExpanded ? null : claim._id) : undefined}
                        />
                      </td>
                    ) : null}
                    {renderAction ? <td>{renderAction(claim)}</td> : null}
                  </tr>
                  {isExpanded && claim.aiAssessment ? (
                    <tr>
                      <td colSpan={columnCount}>
                        <AIAssessmentPanel assessment={claim.aiAssessment} />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
};

export default ClaimsTable;
