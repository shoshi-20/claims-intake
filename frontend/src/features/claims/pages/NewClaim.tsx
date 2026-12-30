import {useState} from 'react';
import {useForm, useWatch} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import {useNavigate} from 'react-router-dom';
import {getErrorMessage, isUnauthorizedError} from '../../../shared/api/http';
import FormField from '../../../shared/ui/FormField';
import DescriptionHintsPanel from '../components/DescriptionHints';
import FileInput from '../components/FileInput';
import {MIN_HINT_CHARACTERS, useCreateClaim, useDescriptionHints} from '../queries';
import {claimSchema, type NewClaimValues} from '../schemas';
import {ClaimType} from '../types';

// Swedish dates are written YYYY-MM-DD, as a date input needs.
const todayInIsrael = () => new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Jerusalem'}).format(new Date());

const NewClaim = () => {
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const createClaim = useCreateClaim();
  const {register, handleSubmit, control, formState} = useForm<NewClaimValues>({
    resolver: zodResolver(claimSchema),
    defaultValues: {claimantName: '', policyNumber: '', claimType: ClaimType.AUTO, incidentDate: todayInIsrael(), description: ''},
  });
  const [description, claimType, incidentDate] = useWatch({control, name: ['description', 'claimType', 'incidentDate']});
  const {hints, isLoading} = useDescriptionHints({description, claimType, incidentDate});

  const submit = handleSubmit(async (claim) => {
    setError('');
    try {
      await createClaim.mutateAsync({claim, file});
      navigate('/claims');
    } catch (err) {
      if (isUnauthorizedError(err)) return;
      setError(getErrorMessage(err, 'The claim could not be submitted. Please try again.'));
    }
  });

  const {errors} = formState;

  return (
    <main className='new-claim-page'>
      <header className='new-claim-header'>
        <h1>New Claim</h1>
      </header>
      <form onSubmit={submit} className='new-claim-form' noValidate>
        <div className='new-claim-grid'>
          <FormField label='Claimant name' type='text' error={errors.claimantName?.message} {...register('claimantName')} />
          <FormField label='Policy number' type='text' error={errors.policyNumber?.message} {...register('policyNumber')} />
        </div>
        <div className='new-claim-grid'>
          <div className='form-field'>
            <label className='form-label' htmlFor='claim-type-field'>
              Claim type
            </label>
            <select id='claim-type-field' className='form-select' {...register('claimType')}>
              {Object.values(ClaimType).map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
          <FormField label='Incident Date' type='date' error={errors.incidentDate?.message} {...register('incidentDate')} />
        </div>
        <FileInput file={file} setFile={setFile} />
        <FormField label='Description' type='textarea' error={errors.description?.message} {...register('description')} />
        <DescriptionHintsPanel hints={hints} isLoading={isLoading} minChars={MIN_HINT_CHARACTERS} currentLength={description.trim().length} />
        {error ? (
          <p className='form-error' role='alert'>
            {error}
          </p>
        ) : null}
        <div className='new-claim-actions'>
          <button type='button' className='btn btn-secondary' onClick={() => navigate('/claims')}>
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
