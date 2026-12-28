import {QueryClientProvider, type QueryClient} from '@tanstack/react-query';
import type {ReactNode} from 'react';

const Providers = ({client, children}: {client: QueryClient; children: ReactNode}) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

export default Providers;
