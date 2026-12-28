import {Link, useNavigate} from 'react-router-dom';
import {loginSchema} from '../schemas';
import {useLogin} from '../useSession';
import CredentialsForm from './CredentialsForm';

const StaffLoginPage = () => {
  const navigate = useNavigate();
  const login = useLogin();

  return (
    <CredentialsForm
      schema={loginSchema}
      subtitle='Staff sign in'
      submitLabel='Login'
      failureMessage='Login failed. Please try again.'
      onValid={async (values) => {
        await login.mutateAsync({...values, kind: 'staff'});
        navigate('/claims');
      }}
    >
      <p className='auth-link-row'>
        Not staff? <Link to='/login'>Customer sign in</Link>
      </p>
    </CredentialsForm>
  );
};

export default StaffLoginPage;
