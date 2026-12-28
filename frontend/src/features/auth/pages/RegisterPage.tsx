import {Link, useNavigate} from 'react-router-dom';
import {register} from '../api';
import {registerSchema} from '../schemas';
import CredentialsForm from './CredentialsForm';

const RegisterPage = () => {
  const navigate = useNavigate();

  return (
    <CredentialsForm
      schema={registerSchema}
      subtitle='Create a new account'
      submitLabel='Register'
      failureMessage='Registration failed. Please try again.'
      onValid={async ({email, password}) => {
        await register(email, password);
        navigate('/login');
      }}
    >
      <p className='auth-link-row'>
        Already have an account? <Link to='/login'>Login</Link>
      </p>
    </CredentialsForm>
  );
};

export default RegisterPage;
