import {screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';
import {fail, ok, pageOf, renderApp, STATS} from '../../helpers/renderApp';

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
    renderApp('/claims', {'GET /auth/me': ok(CUSTOMER), 'GET /claims': ok(pageOf([claim()])), 'GET /claims/stats': STATS});

    await rowOf('POL-1');
    expect(screen.getByRole('button', {name: '+ New claim'})).toBeTruthy();
    expect(screen.queryByLabelText('Status')).toBeNull();
    expect(screen.queryByRole('columnheader', {name: 'Action'})).toBeNull();
  });

  it.each([
    ['a customer sees no AI risk column', CUSTOMER, 0],
    ['an adjuster sees the AI risk column', ADJUSTER, 1],
  ])('%s', async (_label, user, columns) => {
    renderApp('/claims', {'GET /auth/me': ok(user), 'GET /claims': ok(pageOf([claim()])), 'GET /claims/stats': STATS});

    await rowOf('POL-1');
    expect(screen.queryAllByRole('columnheader', {name: 'AI Risk'})).toHaveLength(columns);
    expect(screen.queryAllByText('Not analyzed')).toHaveLength(columns);
  });

  it('AllClaims sends the chosen filters as query parameters', async () => {
    const {sent} = renderApp('/claims', {'GET /auth/me': ok(ADJUSTER), 'GET /claims': ok(pageOf([claim()])), 'GET /claims/stats': STATS});

    await userEvent.selectOptions(await screen.findByLabelText('Status'), 'In review');
    await userEvent.selectOptions(screen.getByLabelText('AI risk'), 'High');

    await waitFor(() => expect(sent('GET /claims').at(-1)?.params).toEqual({status: 'In review', riskLevel: 'High', page: 1}));
  });

  it('changing a status refreshes the list', async () => {
    let status = 'Pending';
    const {sent} = renderApp('/claims', {
      'GET /auth/me': ok(ADJUSTER),
      'GET /claims': () => ({status: 200, data: pageOf([claim({status})])}),
      'GET /claims/stats': STATS,
      'PATCH /claims/c1/status': () => {
        status = 'In review';
        return {status: 200, data: claim({status})};
      },
    });

    await userEvent.click(await screen.findByRole('button', {name: 'Start review POL-1'}));

    expect(await screen.findByRole('button', {name: 'Approve POL-1'})).toBeTruthy();
    expect(screen.getByRole('button', {name: 'Reject POL-1'})).toBeTruthy();
    expect(sent('GET /claims')).toHaveLength(2);
  });

  it.each([
    ['Approve', 'Approved'],
    ['Reject', 'Rejected'],
  ])('%s is sent only after it is confirmed, and leaves no more actions', async (action, decision) => {
    let status = 'In review';
    const {sent} = renderApp('/claims', {
      'GET /auth/me': ok(ADJUSTER),
      'GET /claims': () => ({status: 200, data: pageOf([claim({status})])}),
      'GET /claims/stats': STATS,
      'PATCH /claims/c1/status': () => {
        status = decision;
        return {status: 200, data: claim({status})};
      },
    });

    await userEvent.click(await screen.findByRole('button', {name: `${action} POL-1`}));
    const dialog = await screen.findByRole('dialog');
    expect(sent('PATCH /claims/c1/status')).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', {name: action}));

    await waitFor(() => expect(screen.queryByRole('button', {name: `${action} POL-1`})).toBeNull());
    expect(sent('PATCH /claims/c1/status').map(({data}) => JSON.parse(data))).toEqual([{status: decision}]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('cancelling a decision changes nothing', async () => {
    const {sent} = renderApp('/claims', {
      'GET /auth/me': ok(ADJUSTER),
      'GET /claims': ok(pageOf([claim({status: 'In review'})])),
      'GET /claims/stats': STATS,
    });

    await userEvent.click(await screen.findByRole('button', {name: 'Approve POL-1'}));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Cancel'}));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', {name: 'Approve POL-1'})).toBeTruthy();
    expect(sent('PATCH /claims/c1/status')).toHaveLength(0);
  });

  it('a double click sends one status change', async () => {
    let finish = () => {};
    const {sent} = renderApp('/claims', {
      'GET /auth/me': ok(ADJUSTER),
      'GET /claims': ok(pageOf([claim()])),
      'GET /claims/stats': STATS,
      'PATCH /claims/c1/status': () => new Promise((resolve) => (finish = () => resolve({status: 200, data: claim()}))),
    });

    await userEvent.dblClick(await screen.findByRole('button', {name: 'Start review POL-1'}));

    expect(sent('PATCH /claims/c1/status')).toHaveLength(1);
    finish();
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', {name: 'Start review POL-1'}).disabled).toBe(false));
  });

  it('a 409 on status change shows the message and reloads the list', async () => {
    const {sent} = renderApp('/claims', {
      'GET /auth/me': ok(ADJUSTER),
      'GET /claims': ok(pageOf([claim()])), 'GET /claims/stats': STATS,
      'PATCH /claims/c1/status': fail(409, 'The claim was changed by someone else'),
    });

    await userEvent.click(await screen.findByRole('button', {name: 'Start review POL-1'}));

    expect((await screen.findByRole('alert')).textContent).toBe('The claim was changed by someone else');
    await waitFor(() => expect(sent('GET /claims')).toHaveLength(2));
  });

  it('switching users shows no claims cached for the previous one', async () => {
    let user = CUSTOMER;
    renderApp('/claims', {
      'GET /auth/me': ok(CUSTOMER),
      'POST /auth/logout': () => ({status: 204}),
      'POST /auth/login': () => ({status: 200, data: (user = {id: 'u2', email: 'bob@x.com', role: 'claimant'})}),
      'GET /claims': () => ({status: 200, data: pageOf([claim({policyNumber: user.id === 'u1' ? 'ALICE-POL' : 'BOB-POL'})])}),
      'GET /claims/stats': STATS,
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
      'GET /claims': ok(pageOf([])), 'GET /claims/stats': STATS,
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

describe('pagination and stats', () => {
  // Serves as many claims as `count()` says, 20 to a page.
  const paged = (count: () => number) => (config: {params?: {page?: number}}) => {
    const page = config.params?.page ?? 1;
    const all = Array.from({length: count()}, (_, i) => claim({_id: `c${i + 1}`, policyNumber: `POL-${i + 1}`}));
    return {status: 200, data: pageOf(all.slice((page - 1) * 20, page * 20), all.length, page)};
  };

  it('Next requests page 2 and Previous is disabled on page 1', async () => {
    const {sent} = renderApp('/claims', {'GET /auth/me': ok(CUSTOMER), 'GET /claims': paged(() => 21), 'GET /claims/stats': STATS});

    expect(await screen.findByText('Page 1 of 2')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', {name: 'Previous'}).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', {name: 'Next'}));

    expect(await screen.findByText('POL-21')).toBeTruthy();
    expect(sent('GET /claims').at(-1)?.params).toEqual({page: 2});
    expect(screen.getByRole<HTMLButtonElement>('button', {name: 'Next'}).disabled).toBe(true);
  });

  it('changing a filter returns to page 1', async () => {
    const {sent} = renderApp('/claims', {'GET /auth/me': ok(ADJUSTER), 'GET /claims': paged(() => 21), 'GET /claims/stats': STATS});

    await userEvent.click(await screen.findByRole('button', {name: 'Next'}));
    await screen.findByText('Page 2 of 2');
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'Pending');

    await waitFor(() => expect(sent('GET /claims').at(-1)?.params).toEqual({status: 'Pending', page: 1}));
  });

  it('the cards show the stats, not the number of loaded rows', async () => {
    renderApp('/claims', {
      'GET /auth/me': ok(CUSTOMER),
      'GET /claims': ok(pageOf([claim()], 57)),
      'GET /claims/stats': ok({total: 57, approved: 12, pending: 30}),
    });

    for (const number of ['57', '12', '30']) expect(await screen.findByText(number)).toBeTruthy();
  });

  it('failed stats are reported, not shown as zeros', async () => {
    renderApp('/claims', {'GET /auth/me': ok(CUSTOMER), 'GET /claims': ok(pageOf([claim()])), 'GET /claims/stats': fail(502, 'Service unavailable')});

    expect((await screen.findByRole('alert')).textContent).toBe('Service unavailable');
    expect(screen.getAllByText('—', {selector: '.claim-card-number'})).toHaveLength(3);
  });

  it('a status change that empties the last page shows the previous page', async () => {
    let count = 21;
    renderApp('/claims', {
      'GET /auth/me': ok(ADJUSTER),
      'GET /claims': paged(() => count),
      'GET /claims/stats': STATS,
      'PATCH /claims/c21/status': () => {
        count = 20;
        return {status: 200, data: claim()};
      },
    });

    await userEvent.click(await screen.findByRole('button', {name: 'Next'}));
    await userEvent.click(await screen.findByRole('button', {name: 'Start review POL-21'}));

    expect(await screen.findByText('Page 1 of 1')).toBeTruthy();
    expect(await screen.findByText('POL-20')).toBeTruthy();
  });
});
