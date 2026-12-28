import {QueryClient} from '@tanstack/react-query';
import {isAxiosError} from 'axios';

const isClientError = (error: unknown) => {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  return status !== undefined && status >= 400 && status < 500;
};

export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {retry: (failures, error) => !isClientError(error) && failures < 2},
      mutations: {retry: false},
    },
  });
