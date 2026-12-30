import {cleanup, render} from '@testing-library/react';
import {AxiosError, type InternalAxiosRequestConfig} from 'axios';
import {MemoryRouter, useLocation} from 'react-router-dom';
import {expect, onTestFinished} from 'vitest';
import App from '../../src/app/App';
import Providers from '../../src/app/providers';
import {http} from '../../src/shared/api/http';
import {createQueryClient} from '../../src/shared/api/queryClient';

// jsdom has no modal dialogs.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
  this.dispatchEvent(new Event('close'));
};

type Reply = {status: number; data?: unknown};
export type Handler = (config: InternalAxiosRequestConfig) => Reply | Promise<Reply>;

export const ok =
  (data?: unknown): Handler =>
  () => ({status: 200, data});
export const fail =
  (status: number, error = 'x'): Handler =>
  () => ({status, data: {error}});

const Path = () => <output data-testid='path'>{useLocation().pathname}</output>;

export const renderApp = (path: string, handlers: Record<string, Handler>) => {
  const requests: InternalAxiosRequestConfig[] = [];
  const unexpected: string[] = [];
  const realAdapter = http.defaults.adapter;

  http.defaults.adapter = async (config) => {
    requests.push(config);
    const key = `${config.method?.toUpperCase()} ${config.url}`;
    const handler = handlers[key];
    if (!handler) unexpected.push(key);
    const {status, data} = handler ? await handler(config) : {status: 500, data: undefined};
    const response = {status, data, statusText: '', headers: {}, config};
    if (status >= 400) throw new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, {}, response);
    return response;
  };

  const client = createQueryClient();
  client.setDefaultOptions({queries: {...client.getDefaultOptions().queries, retryDelay: 0}, mutations: client.getDefaultOptions().mutations});

  onTestFinished(() => {
    cleanup();
    client.clear();
    http.defaults.adapter = realAdapter;
    expect(unexpected).toEqual([]);
  });

  render(
    <Providers client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
        <Path />
      </MemoryRouter>
    </Providers>,
  );

  const sent = (key: string) => requests.filter((config) => `${config.method?.toUpperCase()} ${config.url}` === key);
  return {requests, sent, client};
};

export const pageOf = (items: unknown[], total = items.length, page = 1) => ({items, total, page, pageSize: 20});
export const STATS = ok({total: 0, approved: 0, pending: 0});
