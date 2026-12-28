import {Routes, Route, useNavigate} from 'react-router-dom';
import './App.tsx';
import Claims from '../features/claims/pages/Claims';
import NewClaim from '../features/claims/pages/NewClaim';
import AuthenticationCard from '../features/auth/pages/AuthenticationCard';
import {useCallback, useEffect, useState} from 'react';
import {AuthContext, type LoginKind} from '../features/auth/context';
import {login as loginRequest, staffLogin as staffLoginRequest} from '../features/auth/api';
import {registerUnauthorizedHandler} from '../shared/api/http';
import {getUserFromToken, loginPathFor} from '../features/auth/token';

function App() {
  const navigate = useNavigate();
  const [token, setToken] = useState('');
  const currentUser = token ? getUserFromToken(token) : null;
  const role = currentUser?.role ?? null;

  // Ends the session and returns to the sign-in page for this user's role. The path is worked
  // out before the token is cleared, while the role is still known.
  const endSession = useCallback(() => {
    const path = loginPathFor(role);
    setToken('');
    navigate(path);
  }, [navigate, role]);

  // When the gateway rejects the token (expired or invalid), the session ends the same way.
  useEffect(() => {
    registerUnauthorizedHandler(endSession);
  }, [endSession]);

  const login = async (email: string, password: string, kind: LoginKind = 'customer') => {
    const response = kind === 'staff' ? await staffLoginRequest(email, password) : await loginRequest(email, password);
    setToken(response.token);
  };

  // The `key`s give each form its own state, so an error shown on one page does not follow
  // the user to the other.
  return (
    <AuthContext.Provider value={{token, currentUser, login, logout: endSession, setToken}}>
      <Routes>
        <Route path='/' element={<AuthenticationCard key='login' action='login' />} />
        <Route path='/login' element={<AuthenticationCard key='login' action='login' />} />
        <Route path='/staff/login' element={<AuthenticationCard key='staff-login' action='staff-login' />} />
        <Route path='/register' element={<AuthenticationCard key='register' action='register' />} />
        <Route path='/claims' element={<Claims />} />
        <Route path='/claims/new' element={<NewClaim />} />
      </Routes>
    </AuthContext.Provider>
  );
}

export default App;
