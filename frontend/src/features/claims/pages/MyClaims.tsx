import {useNavigate} from 'react-router-dom';
import {getErrorMessage} from '../../../shared/api/http';
import ClaimsLayout from '../components/ClaimsLayout';
import ClaimsTable from '../components/ClaimsTable';
import {usePagedClaims} from '../usePagedClaims';
import Pagination from '../../../shared/ui/Pagination';

const MyClaims = () => {
  const navigate = useNavigate();
  const {claims, error, page, pageCount, setPage} = usePagedClaims();

  return (
    <ClaimsLayout
      title='My Claims'
      action={
        <button type='button' className='btn btn-secondary' onClick={() => navigate('/claims/new')}>
          + New claim
        </button>
      }
      error={error ? getErrorMessage(error, 'Could not load claims. Please try again.') : ''}
    >
      <ClaimsTable claims={claims} />
      <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />
    </ClaimsLayout>
  );
};

export default MyClaims;
