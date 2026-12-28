import {screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';
import {fail, ok, renderApp} from '../../helpers/renderApp';

const CUSTOMER = {id: 'u1', email: 'alice@x.com', role: 'claimant'};
const ADJUSTER = {id: 'emp-1', email: 'adj@x.com', role: 'adjuster'};
const claim = (overrides = {}) => ({
  _id: 'c1',
  userId: 'u1',
  claimantName: 'Alice Levi',
  policyNumber: 'POL-1',
  claimType: 'Auto',
  incidentDate: '2026-12-20T00:00:00.000Z',
  description: 'Bumper cracked.',
  status: 'Pending',
  ...overrides,
});

const rowOf = async (policy: string) => (await screen.findByText(policy)).closest('tr')!;

const fillClaim = async () => {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Claimant name'), 'Alice Levi');
  await user.type(screen.getByLabelText('Policy number'), 'POL-9');
  await user.type(screen.getByLabelText('Description'), 'Bumper cracked.');
  return user;
};
const attachFile = (user: ReturnType<typeof userEvent.setup>) =>
  user.upload(document.querySelector<HTMLInputElement>('input[type=file]')!, new File(['x'], 'photo.png', {type: 'image/png'}));
const submit = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', {name: 'Submit claim'}));

describe('claims pages', () => {
  it('MyClaims shows the new-claim button and no filters or action column', async () => {
    renderApp('/claims', {'GET /auth/me': ok(CUSTOMER), 'GET /claims': ok([claim()])});

    await rowOf('POL-1');
    expect(screen.getByRole('button', {name: '+ New claim'})).toBeTruthy();
    expect(screen.queryByLabelText('Status')).toBeNull();
    expect(screen.queryByRole('columnheader', {name: 'Action'})).toBeNull();
  });

  it('AllClaims sends the chosen filters as query parameters', async () => {
    const {sent} = renderApp('/claims', {'GET /auth/me': ok(ADJUSTER), 'GET /claims': ok([claim()])});

    await userEvent.selectOptions(await screen.findByLabelText('Status'), 'In review');
    await userEvent.selectOptions(screen.getByLabelText('AI risk'), 'High');

    await waitFor(() => expect(sent('GET /claims').at(-1)?.params).toEqual({status: 'In review', riskLevel: 'High'}));
  });

  it('changing a status refreshes the list', async () => {
    let status = 'Pending';
    const {sent} = renderApp('/claims', {
      'GET /auth/me': ok(ADJUSTER),
      'GET /claims': () => ({status: 200, data: [claim({status})]}),
      'PATCH /claims/c1/status': () => {
        status = 'In review';
        return {status: 200, data: claim({status})};
      },
    });

    await userEvent.selectOptions(within(await rowOf('POL-1')).getByRole('combobox'), 'In review');

    await waitFor(async () => expect(within(await rowOf('POL-1')).getByRole('option', {name: 'Approved'})).toBeTruthy());
    expect(sent('GET /claims')).toHaveLength(2);
  });

  it('a 409 on status change shows the message and reloads the list', async () => {
    const {sent} = renderApp('/claims', {
      'GET /auth/me': ok(ADJUSTER),
      'GET /claims': ok([claim()]),
      'PATCH /claims/c1/status': fail(409, 'The claim was changed by someone else'),
    });

    await userEvent.selectOptions(within(await rowOf('POL-1')).getByRole('combobox'), 'In review');

    expect((await screen.findByRole('alert')).textContent).toBe('The claim was changed by someone else');
    await waitFor(() => expect(sent('GET /claims')).toHaveLength(2));
  });

  it('switching users shows no claims cached for the previous one', async () => {
    let user = CUSTOMER;
    renderApp('/claims', {
      'GET /auth/me': ok(CUSTOMER),
      'POST /auth/logout': () => ({status: 204}),
      'POST /auth/login': () => ({status: 200, data: (user = {id: 'u2', email: 'bob@x.com', role: 'claimant'})}),
      'GET /claims': () => ({status: 200, data: [claim({policyNumber: user.id === 'u1' ? 'ALICE-POL' : 'BOB-POL'})]}),
    });
    await screen.findByText('ALICE-POL');

    await userEvent.click(screen.getByRole('button', {name: 'Sign out'}));
    await userEvent.type(await screen.findByLabelText('Email'), 'bob@x.com');
    await userEvent.type(screen.getByLabelText('Password'), 'password1');
    await userEvent.click(screen.getByRole('button', {name: 'Login'}));

    await screen.findByText('BOB-POL');
    expect(screen.queryByText('ALICE-POL')).toBeNull();
  });
});

describe('new claim', () => {
  it('submitting with a file uploads it, then creates the claim with the key', async () => {
    const upload = vi.fn().mockResolvedValue({ok: true});
    vi.stubGlobal('fetch', upload);
    const {sent} = renderApp('/claims/new', {
      'GET /auth/me': ok(CUSTOMER),
      'GET /claims': ok([]),
      'POST /claims/upload-url': ok({uploadUrl: 'https://s3.test/put', key: 'claims/u1/k-photo.png'}),
      'POST /claims': ok(claim()),
    });

    const user = await fillClaim();
    await attachFile(user);
    await submit(user);

    await waitFor(() => expect(screen.getByTestId('path').textContent).toBe('/claims'));
    expect(upload).toHaveBeenCalledWith('https://s3.test/put', expect.objectContaining({method: 'PUT'}));
    expect(JSON.parse(sent('POST /claims')[0].data).documentKey).toBe('claims/u1/k-photo.png');
    vi.unstubAllGlobals();
  });

  it('a failed upload shows an error and creates no claim', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ok: false, statusText: 'Forbidden'}));
    const {sent} = renderApp('/claims/new', {
      'GET /auth/me': ok(CUSTOMER),
      'POST /claims/upload-url': ok({uploadUrl: 'https://s3.test/put', key: 'k'}),
    });

    const user = await fillClaim();
    await attachFile(user);
    await submit(user);

    expect((await screen.findByRole('alert')).textContent).toBe('The claim could not be submitted. Please try again.');
    expect(sent('POST /claims')).toHaveLength(0);
    vi.unstubAllGlobals();
  });

  it('typing a description sends one hints request, after the pause', async () => {
    const hints = {completeness: 70, missing: [], suggestions: [], isReadyToSubmit: false};
    const {sent} = renderApp('/claims/new', {'GET /auth/me': ok(CUSTOMER), 'POST /claims/check-description': ok(hints)});

    await userEvent.type(await screen.findByLabelText('Description'), 'The car in front of me stopped and I hit its rear bumper hard.');
    expect(sent('POST /claims/check-description')).toHaveLength(0);

    expect(await screen.findByText('70% complete', undefined, {timeout: 3000})).toBeTruthy();
    expect(sent('POST /claims/check-description')).toHaveLength(1);
  });
});
