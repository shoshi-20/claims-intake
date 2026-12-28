import {Link, useNavigate} from 'react-router-dom';
import {loginSchema} from '../schemas';
import {useLogin} from '../useSession';
import CredentialsForm from './CredentialsForm';

const LoginPage = () => {
  const navigate = useNavigate();
  const login = useLogin();

  return (
    <CredentialsForm
      schema={loginSchema}
      subtitle='Sign in to your account'
      submitLabel='Login'
      failureMessage='Login failed. Please try again.'
      onValid={async (values) => {
        await login.mutateAsync({...values, kind: 'customer'});
        navigate('/claims');
      }}
    >
      <p className='auth-link-row'>
        Don't have an account? <Link to='/register'>Register</Link>
      </p>
      <p className='auth-link-row'>
        Staff member? <Link to='/staff/login'>Staff sign in</Link>
      </p>
    </CredentialsForm>
  );
};

export default LoginPage;
