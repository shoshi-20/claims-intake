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

export const useLogin = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({email, password, kind}: {email: string; password: string; kind: 'customer' | 'staff'}) =>
      (kind === 'staff' ? staffLogin : login)(email, password),
    onSuccess: (user) => setSession(client, user),
  });
};

export const useLogout = () => {
  const client = useQueryClient();
  return useMutation({mutationFn: logout, onSuccess: () => setSession(client, null)});
};
