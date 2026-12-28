import {useNavigate} from 'react-router-dom';
import {getErrorMessage} from '../../../shared/api/http';
import ClaimsLayout from '../components/ClaimsLayout';
import ClaimsTable from '../components/ClaimsTable';
import {useClaims} from '../queries';

const MyClaims = () => {
  const navigate = useNavigate();
  const {data: claims = [], error} = useClaims({});

  return (
    <ClaimsLayout
      title='My Claims'
      action={
        <button type='button' className='btn btn-secondary' onClick={() => navigate('/claims/new')}>
          + New claim
        </button>
      }
      claims={claims}
      error={error ? getErrorMessage(error, 'Could not load claims. Please try again.') : ''}
    >
      <ClaimsTable claims={claims} />
    </ClaimsLayout>
  );
};

export default MyClaims;
