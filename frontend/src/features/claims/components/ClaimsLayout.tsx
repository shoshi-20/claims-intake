import type {ReactNode} from 'react';
import {useLogout, useSession} from '../../auth/useSession';
import {getErrorMessage} from '../../../shared/api/http';
import {useClaimStats} from '../queries';
import ClaimCard from './ClaimCard';

interface ClaimsLayoutProps {
  title: string;
  action?: ReactNode;
  error: string;
  children: ReactNode;
}

const ClaimsLayout = ({title, action, error, children}: ClaimsLayoutProps) => {
  const {data: user} = useSession();
  const logout = useLogout();
  const {data: stats} = useClaimStats();
  const message = logout.isError ? getErrorMessage(logout.error, 'Could not sign out. Please try again.') : error;

  return (
    <main className='claims-page'>
      <nav className='claims-nav'>
        <a className='claims-brand' href='#'>
          Claims Intake
        </a>
        <div className='claims-user'>
          <p className='claims-user-email'>{user?.email}</p>
          <button type='button' className='claims-logout' onClick={() => logout.mutate()}>
            Sign out
          </button>
        </div>
      </nav>
      <div className='claims-header'>
        <h1>{title}</h1>
        {action}
      </div>
      <div className='claims-cards'>
        <ClaimCard text='Total claims' number={stats?.total ?? 0} />
        <ClaimCard text='Approved' number={stats?.approved ?? 0} />
        <ClaimCard text='Pending review' number={stats?.pending ?? 0} />
      </div>
      {message ? (
        <p className='form-error' role='alert'>
          {message}
        </p>
      ) : null}
      {children}
    </main>
  );
};

export default ClaimsLayout;
