import {useState, type ChangeEvent, type ComponentProps} from 'react';
import FormField from '../../../shared/ui/FormField';
import {ClaimStatus, ClaimType, type Claim} from '../types';
import {useNavigate} from 'react-router-dom';
import FileInput from '../components/FileInput';
import {MIN_HINT_CHARACTERS, useCreateClaim, useDescriptionHints} from '../queries';
import {useSession} from '../../auth/useSession';
import DescriptionHintsPanel from '../components/DescriptionHints';
import {getErrorMessage, isUnauthorizedError} from '../../../shared/api/http';

const NewClaim = () => {
  const navigate = useNavigate();
  const {data: currentUser} = useSession();

  const defaultClaim: Claim = {
    _id: '',
    userId: currentUser?.id || '',
    claimantName: '',
    policyNumber: '',
    claimType: ClaimType.AUTO,
    incidentDate: new Date(),
    description: '',
    status: ClaimStatus.PENDING,
  };

  const [claim, setClaim] = useState<Claim>(defaultClaim);
  const [document, setDocument] = useState<File | null>(null);
  const [error, setError] = useState('');
  const createClaim = useCreateClaim();

  const {hints, isLoading: isHintsLoading} = useDescriptionHints({
    description: claim.description,
    claimType: claim.claimType,
    incidentDate: Number.isNaN(claim.incidentDate.getTime()) ? '' : claim.incidentDate.toISOString(),
  });

  const handleChange = (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>, field: keyof Claim) => {
    if (field === 'documentKey' && e.target instanceof HTMLInputElement && e.target.files) {
      setDocument(e.target.files[0]);
      return;
    }
    const value = field === 'incidentDate' ? new Date(e.target.value) : e.target.value;
    setClaim({...claim, [field]: value});
  };

  const handleCancel = () => {
    setClaim(defaultClaim);
    setDocument(null);
    navigate('/claims');
  };

  const handleSubmit: NonNullable<ComponentProps<'form'>['onSubmit']> = async (event) => {
    event.preventDefault();
    setError('');

    if (!claim.claimantName || !claim.policyNumber || !claim.claimType || !claim.incidentDate || !claim.description) {
      setError('Please fill in all required fields');
      return;
    }

    try {
      await createClaim.mutateAsync({claim, file: document});
      navigate('/claims');
    } catch (err) {
      // An expired session is already handled: the app has gone to the login page.
      if (isUnauthorizedError(err)) return;
      setError(getErrorMessage(err, 'The claim could not be submitted. Please try again.'));
    }
  };

  return (
    <main className='new-claim-page'>
      <header className='new-claim-header'>
        <h1>New Claim</h1>
      </header>
      <form onSubmit={handleSubmit} className='new-claim-form'>
        <div className='new-claim-grid'>
          <FormField label='Claimant name' type='text' value={claim?.claimantName || ''} onChange={(e) => handleChange(e, 'claimantName')} />
          <FormField label='Policy number' type='text' value={claim?.policyNumber || ''} onChange={(e) => handleChange(e, 'policyNumber')} />
        </div>
        <div className='new-claim-grid'>
          <div className='form-field'>
            <label className='form-label' htmlFor='claim-type-field'>
              Claim type
            </label>
            <select id='claim-type-field' value={claim?.claimType || ''} onChange={(e) => handleChange(e, 'claimType')} className='form-select'>
              {Object.values(ClaimType).map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
          <FormField
            label='Incident Date'
            type='date'
            value={claim?.incidentDate.toISOString().split('T')[0] || ''}
            onChange={(e) => handleChange(e, 'incidentDate')}
          />
        </div>
        <FileInput file={document} setFile={setDocument} />
        <FormField label='Description' type='textarea' value={claim?.description || ''} onChange={(e) => handleChange(e, 'description')} />
        <DescriptionHintsPanel
          hints={hints}
          isLoading={isHintsLoading}
          minChars={MIN_HINT_CHARACTERS}
          currentLength={claim.description.trim().length}
        />
        {error ? (
          <p className='form-error' role='alert'>
            {error}
          </p>
        ) : null}
        <div className='new-claim-actions'>
          <button type='button' className='btn btn-secondary' onClick={handleCancel}>
            Cancel
          </button>
          <button type='submit' className='btn btn-primary' disabled={createClaim.isPending}>
            {createClaim.isPending ? 'Submitting & analyzing...' : 'Submit claim'}
          </button>
        </div>
      </form>
    </main>
  );
};

export default NewClaim;
