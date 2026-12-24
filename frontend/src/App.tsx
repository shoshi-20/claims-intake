import {Routes, Route, useNavigate} from 'react-router-dom';
import './App.css';
import Claims from './pages/Claims';
import NewClaim from './pages/NewClaim';
import AuthenticationCard from './pages/AuthenticationCard';
import {useEffect, useState} from 'react';
import {AuthContext} from './context';
import {login as loginRequest} from './api/auth.api';
import {registerUnauthorizedHandler} from './api/http';
import {getUserFromToken} from './auth/token';

function App() {
  const navigate = useNavigate();
  const [token, setToken] = useState('');
  const currentUser = token ? getUserFromToken(token) : null;

  // When the gateway rejects the token (expired or invalid), end the session and go to login.
  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setToken('');
      navigate('/login');
    });
  }, [navigate]);

  const login = async (email: string, password: string) => {
    const response = await loginRequest(email, password);
    setToken(response.token);
  };

  const logout = () => {
    setToken('');
  };

  // The `key`s give each form its own state, so an error shown on one page does not follow
  // the user to the other.
  return (
    <AuthContext.Provider value={{token, currentUser, login, logout, setToken}}>
      <Routes>
        <Route path='/' element={<AuthenticationCard key='login' action='login' />} />
        <Route path='/login' element={<AuthenticationCard key='login' action='login' />} />
        <Route path='/register' element={<AuthenticationCard key='register' action='register' />} />
        <Route path='/claims' element={<Claims />} />
        <Route path='/claims/new' element={<NewClaim />} />
      </Routes>
    </AuthContext.Provider>
  );
}

export default App;
