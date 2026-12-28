import {useEffect} from 'react';
import {Navigate, Route, Routes} from 'react-router-dom';
import {useQueryClient} from '@tanstack/react-query';
import '../App.css';
import RequireRole from './RequireRole';
import ClaimsRoute from './ClaimsRoute';
import NewClaim from '../features/claims/pages/NewClaim';
import LoginPage from '../features/auth/pages/LoginPage';
import RegisterPage from '../features/auth/pages/RegisterPage';
import StaffLoginPage from '../features/auth/pages/StaffLoginPage';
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

  return (
    <Routes>
      {/* The keys give each form its own state. */}
      <Route path='/' element={<LoginPage key='login' />} />
      <Route path='/login' element={<LoginPage key='login' />} />
      <Route path='/staff/login' element={<StaffLoginPage />} />
      <Route path='/register' element={<RegisterPage />} />
      <Route
        path='/claims'
        element={
          <RequireRole>
            <ClaimsRoute />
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
