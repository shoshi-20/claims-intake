import {Link, useNavigate} from 'react-router-dom';
import {register} from '../api';
import FormField from '../../../shared/ui/FormField';
import {useContext, useState} from 'react';
import {AuthContext} from '../context';
import {getErrorMessage} from '../../../shared/api/http';

type AuthAction = 'login' | 'register' | 'staff-login';

interface AuthenticationCardProps {
  action: AuthAction;
}

const SUBTITLES: Record<AuthAction, string> = {
  login: 'Sign in to your account',
  register: 'Create a new account',
  'staff-login': 'Staff sign in',
};

const AuthenticationCard: React.FC<AuthenticationCardProps> = ({action}) => {
  const navigate = useNavigate();
  const {login} = useContext(AuthContext);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleLogin = async () => {
    try {
      await login(email, password, action === 'staff-login' ? 'staff' : 'customer');
      navigate('/claims');
    } catch (err) {
      setError(getErrorMessage(err, 'Login failed. Please try again.'));
    }
  };

  const handleRegister = async () => {
    try {
      const user = await register(email, password);
      if (user) navigate('/login');
    } catch (err) {
      setError(getErrorMessage(err, 'Registration failed. Please try again.'));
    }
  };

  const handleSubmit: NonNullable<React.ComponentProps<'form'>['onSubmit']> = async (event) => {
    event.preventDefault();
    setError('');
    if (action === 'register') {
      await handleRegister();
      return;
    }
    await handleLogin();
  };

  return (
    <main className='auth-page'>
      <form className='auth-card' onSubmit={handleSubmit}>
        <h1 className='auth-title'>Claims Intake</h1>
        <p className='auth-subtitle'>{SUBTITLES[action]}</p>
        <FormField label='Email' type='email' value={email} onChange={(e) => setEmail(e.target.value)} />
        <FormField label='Password' type='password' value={password} onChange={(e) => setPassword(e.target.value)} />
        {error ? (
          <p className='form-error' role='alert'>
            {error}
          </p>
        ) : null}
        <button type='submit' className='btn btn-primary auth-action'>
          {action === 'register' ? 'Register' : 'Login'}
        </button>
        {action === 'login' ? (
          <>
            <p className='auth-link-row'>
              Don't have an account? <Link to='/register'>Register</Link>
            </p>
            <p className='auth-link-row'>
              Staff member? <Link to='/staff/login'>Staff sign in</Link>
            </p>
          </>
        ) : null}
        {action === 'register' ? (
          <p className='auth-link-row'>
            Already have an account? <Link to='/login'>Login</Link>
          </p>
        ) : null}
        {action === 'staff-login' ? (
          <p className='auth-link-row'>
            Not staff? <Link to='/login'>Customer sign in</Link>
          </p>
        ) : null}
      </form>
    </main>
  );
};

export default AuthenticationCard;
