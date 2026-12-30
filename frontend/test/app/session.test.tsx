import {screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {focusManager} from '@tanstack/react-query';
import {afterEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {fail, ok, pageOf, renderApp, STATS} from '../helpers/renderApp';

const CUSTOMER = {id: 'u1', email: 'alice@x.com', role: 'claimant'};
const BOB = {id: 'u2', email: 'bob@x.com', role: 'claimant'};
const ADJUSTER = {id: 'emp-1', email: 'adj@x.com', role: 'adjuster'};

const path = () => screen.getByTestId('path').textContent;
const atPath = (expected: string) => waitFor(() => expect(path()).toBe(expected));
const signedIn = (user: object) => ({'GET /auth/me': ok(user), 'GET /claims': ok(pageOf([])), 'GET /claims/stats': STATS});

const fillAndSubmit = async (password: string) => {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Email'), 'alice@x.com');
  await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', {name: 'Login'}));
};

afterEach(() => {
  focusManager.setFocused(undefined);
});

describe('session', () => {
  it('a signed-in user who reloads /claims stays there', async () => {
    renderApp('/claims', signedIn(CUSTOMER));

    expect(await screen.findByText('alice@x.com')).toBeTruthy();
    expect(path()).toBe('/claims');
  });

  it('a signed-out visit to /claims lands on /login without requesting claims', async () => {
    const {sent} = renderApp('/claims', {'GET /auth/me': fail(401)});

    await atPath('/login');
    expect(sent('GET /claims')).toHaveLength(0);
  });

  it('signing in opens the claims page and no request has an Authorization header', async () => {
    const {requests} = renderApp('/login', {'POST /auth/login': ok(CUSTOMER), 'GET /claims': ok(pageOf([])), 'GET /claims/stats': STATS, 'GET /auth/me': ok(CUSTOMER)});

    await fillAndSubmit('correct-horse');

    await atPath('/claims');
    expect(await screen.findByText('alice@x.com')).toBeTruthy();
    for (const request of requests) {
      expect(request.headers.Authorization).toBeUndefined();
      expect(request.withCredentials).toBe(true);
    }
  });

  it('a wrong password shows the server message and stays on the form', async () => {
    renderApp('/login', {'POST /auth/login': fail(401, 'Invalid email or password')});

    await fillAndSubmit('nope');

    expect((await screen.findByRole('alert')).textContent).toBe('Invalid email or password');
    expect(path()).toBe('/login');
  });

  it('an adjuster visiting /claims/new is sent to /claims', async () => {
    renderApp('/claims/new', signedIn(ADJUSTER));

    await atPath('/claims');
  });

  it('a signed-in user opening the main address goes to /claims', async () => {
    renderApp('/', signedIn(CUSTOMER));

    await atPath('/claims');
  });

  it('a signed-out user opening the main address gets the login form', async () => {
    renderApp('/', {'GET /auth/me': fail(401)});

    await atPath('/login');
    expect(screen.getByLabelText('Email')).toBeTruthy();
  });

  it('an unknown path goes to /claims', async () => {
    renderApp('/nowhere', signedIn(CUSTOMER));

    await atPath('/claims');
  });

  it('adjuster logout lands on /staff/login', async () => {
    renderApp('/claims', {...signedIn(ADJUSTER), 'POST /auth/logout': () => ({status: 204})});

    await userEvent.click(await screen.findByRole('button', {name: 'Sign out'}));

    await atPath('/staff/login');
    expect(screen.queryByText('adj@x.com')).toBeNull();
  });

  it('a failed logout keeps the user signed in and shows an error', async () => {
    renderApp('/claims', {...signedIn(CUSTOMER), 'POST /auth/logout': fail(502, 'Service unavailable')});

    await userEvent.click(await screen.findByRole('button', {name: 'Sign out'}));

    expect((await screen.findByRole('alert')).textContent).toBe('Service unavailable');
    expect(path()).toBe('/claims');
    expect(screen.getByText('alice@x.com')).toBeTruthy();
  });

  it('a 401 on /claims for an adjuster lands on /staff/login', async () => {
    renderApp('/claims', {'GET /auth/me': ok(ADJUSTER), 'GET /claims': fail(401, 'Invalid token'), 'GET /claims/stats': fail(401, 'Invalid token')});

    await atPath('/staff/login');
  });

  it('an unreachable /auth/me shows Retry, not the login page, and Retry recovers', async () => {
    let isDown = true;
    renderApp('/claims', {'GET /auth/me': () => (isDown ? {status: 503} : {status: 200, data: CUSTOMER}), 'GET /claims': ok(pageOf([])), 'GET /claims/stats': STATS});

    const retry = await screen.findByRole('button', {name: 'Retry'});
    expect(path()).toBe('/claims');

    isDown = false;
    await userEvent.click(retry);

    expect(await screen.findByText('alice@x.com')).toBeTruthy();
  });

  it('refocusing after another user signed in shows the new user', async () => {
    let user = CUSTOMER;
    const {client} = renderApp('/claims', {'GET /auth/me': () => ({status: 200, data: user}), 'GET /claims': ok(pageOf([])), 'GET /claims/stats': STATS});
    await screen.findByText('alice@x.com');

    user = ADJUSTER;
    focusManager.setFocused(false);
    focusManager.setFocused(true);

    expect(await screen.findByText('adj@x.com')).toBeTruthy();
    expect(screen.queryByText('alice@x.com')).toBeNull();
    await waitFor(() => expect(client.getQueryCache().findAll({queryKey: ['claims', CUSTOMER.id]})).toHaveLength(0));
  });
});

describe('two windows', () => {
  const otherWindow = () => {
    const channel = new BroadcastChannel('session');
    onTestFinished(() => channel.close());
    return channel;
  };

  it('a claim being written is dropped when another window signs in as someone else', async () => {
    let user = CUSTOMER;
    const {client} = renderApp('/claims/new', {'GET /auth/me': () => ({status: 200, data: user})});
    await userEvent.type(await screen.findByLabelText('Claimant name'), 'Alice Levi');

    user = BOB;
    otherWindow().postMessage(null);

    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Claimant name').value).toBe(''));
    expect(client.getQueryData(['session'])).toEqual(BOB);
  });

  it('signing out in another window signs this one out', async () => {
    let isSignedIn = true;
    renderApp('/claims', {...signedIn(CUSTOMER), 'GET /auth/me': () => (isSignedIn ? {status: 200, data: CUSTOMER} : {status: 401})});
    await screen.findByText('alice@x.com');

    isSignedIn = false;
    otherWindow().postMessage(null);

    await atPath('/login');
  });

  it('signing in and signing out are each announced once', async () => {
    const heard = vi.fn();
    otherWindow().onmessage = heard;
    renderApp('/login', {...signedIn(CUSTOMER), 'POST /auth/login': ok(CUSTOMER), 'POST /auth/logout': () => ({status: 204})});

    await fillAndSubmit('correct-horse');
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(1));

    await userEvent.click(await screen.findByRole('button', {name: 'Sign out'}));
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(2));
  });

  it('a window does not re-check the session for its own sign-in', async () => {
    const {sent} = renderApp('/login', {...signedIn(CUSTOMER), 'POST /auth/login': ok(CUSTOMER)});

    await fillAndSubmit('correct-horse');

    await screen.findByText('alice@x.com');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent('GET /auth/me')).toHaveLength(0);
  });
});
