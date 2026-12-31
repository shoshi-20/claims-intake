import {screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it} from 'vitest';
import {fail, ok, pageOf, renderApp, STATS} from '../../helpers/renderApp';

const fill = async (email: string, password: string, button: string) => {
  const user = userEvent.setup();
  if (email) await user.type(screen.getByLabelText('Email'), email);
  if (password) await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', {name: button}));
};

describe('auth forms', () => {
  it.each([
    ['/login', 'Login'],
    ['/staff/login', 'Login'],
    ['/register', 'Register'],
  ])('invalid fields on %s show messages and send no request', async (path, button) => {
    const {requests} = renderApp(path, {});

    await fill('not-an-email', '', button);

    expect(await screen.findByText('Invalid email address')).toBeTruthy();
    expect(screen.getByText(path === '/register' ? 'Password must be at least 8 characters' : 'Password is required')).toBeTruthy();
    expect(requests).toHaveLength(0);
  });

  it.each([
    ['7 characters', 'a'.repeat(7), 'Password must be at least 8 characters'],
    ['73 bytes', 'a'.repeat(73), 'Password is too long (at most 72 bytes)'],
  ])('register rejects a password of %s', async (_label, password, message) => {
    const {requests} = renderApp('/register', {});

    await fill('a@x.com', password, 'Register');

    expect(await screen.findByText(message)).toBeTruthy();
    expect(requests).toHaveLength(0);
  });

  it('register sends the trimmed email and goes to the login page', async () => {
    const {sent} = renderApp('/register', {'POST /auth/register': ok({id: 'u1', email: 'a@x.com'})});

    await fill('  a@x.com ', 'password1', 'Register');

    await waitFor(() => expect(screen.getByTestId('path').textContent).toBe('/login'));
    expect(JSON.parse(sent('POST /auth/register')[0].data)).toEqual({email: 'a@x.com', password: 'password1'});
  });

  it('login accepts a short password and lets the server decide', async () => {
    const {sent} = renderApp('/login', {'POST /auth/login': fail(401, 'Invalid email or password')});

    await fill('a@x.com', 'x', 'Login');

    expect((await screen.findByRole('alert')).textContent).toBe('Invalid email or password');
    expect(sent('POST /auth/login')).toHaveLength(1);
  });

  it('staff login uses the staff endpoint', async () => {
    const adjuster = {id: 'emp-1', email: 'adj@x.com', role: 'adjuster'};
    const {sent} = renderApp('/staff/login', {
      'POST /auth/staff/login': ok(adjuster),
      'GET /claims': ok(pageOf([])),
      'GET /claims/stats': STATS,
    });

    await fill('adj@x.com', 'password1', 'Login');

    await waitFor(() => expect(screen.getByTestId('path').textContent).toBe('/claims'));
    expect(sent('POST /auth/staff/login')).toHaveLength(1);
  });
});
