import type {ReactNode} from 'react';
import {useLogout, useSession} from '../../auth/useSession';
import {getErrorMessage} from '../../../shared/api/http';
import {ClaimStatus, type Claim} from '../types';
import ClaimCard from './ClaimCard';

interface ClaimsLayoutProps {
  title: string;
  action?: ReactNode;
  claims: Claim[];
  error: string;
  children: ReactNode;
}

const ClaimsLayout = ({title, action, claims, error, children}: ClaimsLayoutProps) => {
  const {data: user} = useSession();
  const logout = useLogout();
  const count = (status: ClaimStatus) => claims.filter((claim) => claim.status === status).length;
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
        <ClaimCard text='Total claims' number={claims.length} />
        <ClaimCard text='Approved' number={count(ClaimStatus.APPROVED)} />
        <ClaimCard text='Pending review' number={count(ClaimStatus.PENDING)} />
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
