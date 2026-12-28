import {useMutation, useQuery, useQueryClient, type QueryClient} from '@tanstack/react-query';
import {getMe, login, logout, staffLogin} from './api';
import type {Role, User} from './types';

export const SESSION_KEY = ['session'] as const;

export const loginPathFor = (role: Role | null): string => (role === 'adjuster' ? '/staff/login' : '/login');

// Replaces the user and drops everything cached for the previous one.
export const setSession = async (client: QueryClient, user: User | null) => {
  await client.cancelQueries({queryKey: SESSION_KEY});
  client.removeQueries({predicate: (query) => query.queryKey[0] !== SESSION_KEY[0]});
  client.setQueryData(SESSION_KEY, user);
};

export const useSession = () =>
  useQuery({queryKey: SESSION_KEY, queryFn: getMe, staleTime: Infinity, refetchOnWindowFocus: 'always'});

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
