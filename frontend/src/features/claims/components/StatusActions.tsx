import {useState} from 'react';
import ConfirmDialog from '../../../shared/ui/ConfirmDialog';
import {allowedNextStatuses, isFinalStatus, statusActionLabel} from '../status';
import type {Claim} from '../types';

interface StatusActionsProps {
  claim: Claim;
  disabled: boolean;
  onChange: (status: string) => void;
}

const StatusActions = ({claim, disabled, onChange}: StatusActionsProps) => {
  const [decision, setDecision] = useState<string | null>(null);
  const nextStatuses = allowedNextStatuses(claim.status);
  if (nextStatuses.length === 0) return '—';

  return (
    <div className='status-actions'>
      {nextStatuses.map((status) => (
        <button
          key={status}
          type='button'
          className='btn btn-secondary'
          aria-label={`${statusActionLabel(status)} ${claim.policyNumber}`}
          disabled={disabled}
          onClick={() => (isFinalStatus(status) ? setDecision(status) : onChange(status))}
        >
          {statusActionLabel(status)}
        </button>
      ))}
      {decision ? (
        <ConfirmDialog
          title={`${statusActionLabel(decision)} this claim?`}
          confirmLabel={statusActionLabel(decision)}
          onConfirm={() => onChange(decision)}
          onClose={() => setDecision(null)}
        >
          {claim.policyNumber}, {claim.claimantName}. This cannot be undone.
        </ConfirmDialog>
      ) : null}
    </div>
  );
};

export default StatusActions;
