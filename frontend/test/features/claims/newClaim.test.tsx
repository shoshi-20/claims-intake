import {fireEvent, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {ok, pageOf, renderApp, STATS} from '../../helpers/renderApp';

const CUSTOMER = {id: 'u1', email: 'alice@x.com', role: 'claimant'};
const SIGNED_IN = {'GET /auth/me': ok(CUSTOMER)};

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), {target: {value}});
const fill = async (description = 'Bumper cracked.') => {
  await screen.findByLabelText('Claimant name');
  type('Claimant name', ' Alice Levi ');
  type('Policy number', 'POL-9');
  type('Incident Date', '2026-12-20');
  type('Description', description);
};
const submit = () => userEvent.click(screen.getByRole('button', {name: /Submit/}));

describe('new claim form', () => {
  it.each([
    ['01:30 in winter', '2026-12-28T23:30:00Z', '2026-12-29'],
    ['00:30 in summer', '2026-07-01T21:30:00Z', '2026-07-02'],
    ['23:30 in winter', '2026-12-29T21:30:00Z', '2026-12-29'],
  ])('the incident date starts as today in Israel at %s', async (_label, now, today) => {
    vi.setSystemTime(now);
    onTestFinished(() => void vi.useRealTimers());
    renderApp('/claims/new', SIGNED_IN);

    expect((await screen.findByLabelText<HTMLInputElement>('Incident Date')).value).toBe(today);
  });

  it('empty fields show messages and send no request', async () => {
    const {sent} = renderApp('/claims/new', SIGNED_IN);
    await screen.findByLabelText('Claimant name');
    type('Incident Date', '');

    await submit();

    for (const message of ['Claimant name is required', 'Policy number is required', 'Incident date is required', 'Description is required']) {
      expect(await screen.findByText(message)).toBeTruthy();
    }
    expect(sent('POST /claims')).toHaveLength(0);
  });

  it('a description of 5001 characters is rejected', async () => {
    const {sent} = renderApp('/claims/new', {...SIGNED_IN, 'POST /claims/check-description': ok({completeness: 1, missing: [], suggestions: []})});
    await fill('a'.repeat(5001));

    await submit();

    expect(await screen.findByText('Description is too long (at most 5000 characters)')).toBeTruthy();
    expect(sent('POST /claims')).toHaveLength(0);
  });

  it('the request holds only the form fields', async () => {
    const {sent} = renderApp('/claims/new', {
      ...SIGNED_IN,
      'POST /claims': ok({_id: 'c1'}),
      'GET /claims': ok(pageOf([])),
      'GET /claims/stats': STATS,
    });
    await fill();

    await submit();

    await waitFor(() => expect(sent('POST /claims')).toHaveLength(1));
    expect(JSON.parse(sent('POST /claims')[0].data)).toEqual({
      claimantName: 'Alice Levi',
      policyNumber: 'POL-9',
      claimType: 'Auto',
      incidentDate: '2026-12-20',
      description: 'Bumper cracked.',
    });
  });

  it('the submit button is disabled while the claim is being sent', async () => {
    const {sent} = renderApp('/claims/new', {...SIGNED_IN, 'POST /claims': () => new Promise(() => {})});
    await fill();

    await submit();

    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', {name: /Submit/}).disabled).toBe(true));
    expect(sent('POST /claims')).toHaveLength(1);
  });
});
