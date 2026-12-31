import {useEffect} from 'react';
import {useMutation, useQuery, useQueryClient, type QueryClient} from '@tanstack/react-query';
import {getMe, login, logout, staffLogin} from './api';
import type {Role, User} from './types';

export const SESSION_KEY = ['session'] as const;

export const loginPathFor = (role: Role | null): string => (role === 'adjuster' ? '/staff/login' : '/login');

const dropUserData = (client: QueryClient) => client.removeQueries({predicate: (query) => query.queryKey[0] !== SESSION_KEY[0]});

// Replaces the user and drops everything cached for the previous one.
export const setSession = async (client: QueryClient, user: User | null) => {
  await client.cancelQueries({queryKey: SESSION_KEY});
  dropUserData(client);
  client.setQueryData(SESSION_KEY, user);
};

// Another tab may have signed in as someone else since the last check.
const fetchSession = async ({client}: {client: QueryClient}) => {
  const user = await getMe();
  const previous = client.getQueryData<User | null>(SESSION_KEY);
  if (previous && previous.id !== user?.id) dropUserData(client);
  return user;
};

export const useSession = () =>
  useQuery({queryKey: SESSION_KEY, queryFn: fetchSession, staleTime: Infinity, refetchOnWindowFocus: 'always'});

// All windows share one session cookie. Sender and listener use the same channel object,
// so a window never hears its own messages.
const sessionChannel = new BroadcastChannel('session');
const tellOtherWindows = () => sessionChannel.postMessage(null);

// Re-checks who is signed in when another window signs in or out.
export const useSessionSync = () => {
  const client = useQueryClient();
  useEffect(() => {
    const recheck = () => void client.invalidateQueries({queryKey: SESSION_KEY});
    sessionChannel.addEventListener('message', recheck);
    return () => sessionChannel.removeEventListener('message', recheck);
  }, [client]);
};

export const useLogin = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({email, password, kind}: {email: string; password: string; kind: 'customer' | 'staff'}) =>
      (kind === 'staff' ? staffLogin : login)(email, password),
    onSuccess: (user) => {
      tellOtherWindows();
      return setSession(client, user);
    },
  });
};

export const useLogout = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: logout,
    onSuccess: () => {
      tellOtherWindows();
      return setSession(client, null);
    },
  });
};
