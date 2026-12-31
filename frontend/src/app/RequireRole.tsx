import {Fragment, useState, type ReactNode} from 'react';
import {Navigate} from 'react-router-dom';
import type {Role} from '../features/auth/types';
import {loginPathFor, useSession} from '../features/auth/useSession';

const RequireRole = ({role, children}: {role?: Role; children: ReactNode}) => {
  const {data: user, isError, refetch} = useSession();
  // Remembered so an ended session returns to the right login page.
  const [lastRole, setLastRole] = useState<Role | null>(null);
  if (user && user.role !== lastRole) setLastRole(user.role);

  if (user === undefined) {
    if (!isError) return <p>Loading…</p>;
    return (
      <main className='auth-page'>
        <p className='form-error' role='alert'>
          Could not check your session.
        </p>
        <button type='button' className='btn btn-secondary' onClick={() => refetch()}>
          Retry
        </button>
      </main>
    );
  }
  if (!user) return <Navigate to={loginPathFor(lastRole ?? role ?? null)} replace />;
  if (role && user.role !== role) return <Navigate to='/claims' replace />;

  // Keyed by user, so page state never carries over to another account.
  return <Fragment key={user.id}>{children}</Fragment>;
};

export default RequireRole;
