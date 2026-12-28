import {useEffect} from 'react';
import {Navigate, Route, Routes} from 'react-router-dom';
import {useQueryClient} from '@tanstack/react-query';
import '../App.css';
import RequireRole from './RequireRole';
import Claims from '../features/claims/pages/Claims';
import NewClaim from '../features/claims/pages/NewClaim';
import AuthenticationCard from '../features/auth/pages/AuthenticationCard';
import {SESSION_KEY, setSession} from '../features/auth/useSession';
import {registerUnauthorizedHandler} from '../shared/api/http';

function App() {
  const client = useQueryClient();

  // RequireRole does the redirect once the user is gone.
  useEffect(() => {
    registerUnauthorizedHandler(() => {
      if (client.getQueryData(SESSION_KEY)) void setSession(client, null);
    });
  }, [client]);

  // The `key`s give each form its own state.
  return (
    <Routes>
      <Route path='/' element={<AuthenticationCard key='login' action='login' />} />
      <Route path='/login' element={<AuthenticationCard key='login' action='login' />} />
      <Route path='/staff/login' element={<AuthenticationCard key='staff-login' action='staff-login' />} />
      <Route path='/register' element={<AuthenticationCard key='register' action='register' />} />
      <Route
        path='/claims'
        element={
          <RequireRole>
            <Claims />
          </RequireRole>
        }
      />
      <Route
        path='/claims/new'
        element={
          <RequireRole role='claimant'>
            <NewClaim />
          </RequireRole>
        }
      />
      <Route path='*' element={<Navigate to='/claims' replace />} />
    </Routes>
  );
}

export default App;
