import {useState} from 'react';
import {getErrorMessage} from '../../../shared/api/http';
import type {ClaimFilters} from '../api';
import ClaimsLayout from '../components/ClaimsLayout';
import ClaimsTable from '../components/ClaimsTable';
import {useUpdateStatus} from '../queries';
import {usePagedClaims} from '../usePagedClaims';
import Pagination from '../../../shared/ui/Pagination';
import {allowedNextStatuses} from '../status';
import {ClaimStatus, type AIRiskLevel, type Claim} from '../types';

const RISK_LEVELS: AIRiskLevel[] = ['Low', 'Medium', 'High'];

const AllClaims = () => {
  const [filters, setFilters] = useState<ClaimFilters>({});
  const {claims, error, page, pageCount, setPage} = usePagedClaims(filters);
  const updateStatus = useUpdateStatus();

  const changeFilter = (name: keyof ClaimFilters, value: string) => {
    updateStatus.reset();
    setPage(1);
    setFilters((current) => ({...current, [name]: value}));
  };

  const renderFilter = (id: string, label: string, name: keyof ClaimFilters, options: string[]) => (
    <div className='form-field'>
      <label className='form-label' htmlFor={id}>
        {label}
      </label>
      <select id={id} className='form-select' value={filters[name] ?? ''} onChange={(e) => changeFilter(name, e.target.value)}>
        <option value=''>All</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );

  const renderAction = (claim: Claim) => {
    const nextStatuses = allowedNextStatuses(claim.status);
    if (!claim._id || nextStatuses.length === 0) return '—';
    return (
      <select
        className='form-select'
        aria-label={`Change the status of policy ${claim.policyNumber}`}
        value=''
        onChange={(e) => updateStatus.mutate({id: claim._id!, status: e.target.value})}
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
    );
  };

  const message = updateStatus.isError
    ? getErrorMessage(updateStatus.error, 'Could not change the status. Please try again.')
    : error
      ? getErrorMessage(error, 'Could not load claims. Please try again.')
      : '';

  return (
    <ClaimsLayout title='All Claims' error={message}>
      <div className='claims-filters'>
        {renderFilter('status-filter', 'Status', 'status', Object.values(ClaimStatus))}
        {renderFilter('risk-filter', 'AI risk', 'riskLevel', RISK_LEVELS)}
      </div>
      <ClaimsTable claims={claims} renderAction={renderAction} />
      <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />
    </ClaimsLayout>
  );
};

export default AllClaims;
