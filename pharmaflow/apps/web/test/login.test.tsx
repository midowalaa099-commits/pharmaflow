import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ar } from '@/lib/dictionaries';
import { I18nProvider } from '@/lib/i18n';
import { ApiError } from '@/lib/api';

const login = vi.fn();
const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, push: vi.fn() }) }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ login, user: null }) }));

const { default: LoginPage } = await import('@/app/login/page');
const renderPage = () => render(<I18nProvider initial="ar"><LoginPage /></I18nProvider>);

beforeEach(() => { login.mockReset(); replace.mockReset(); });

it('validates the form before calling the API', async () => {
  renderPage();
  await userEvent.type(screen.getByLabelText(ar.auth.email), 'not-an-email');
  await userEvent.click(screen.getByRole('button', { name: ar.auth.submit }));
  expect(await screen.findByText(ar.auth.emailInvalid)).toBeInTheDocument();
  expect(screen.getByText(ar.common.required)).toBeInTheDocument();
  expect(login).not.toHaveBeenCalled();
});

it('logs in and redirects to the dashboard', async () => {
  login.mockResolvedValue(undefined);
  renderPage();
  await userEvent.type(screen.getByLabelText(ar.auth.email), 'owner@demo.pharmaflow.local');
  await userEvent.type(screen.getByLabelText(ar.auth.password), 'secret');
  await userEvent.click(screen.getByRole('button', { name: ar.auth.submit }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
  expect(login).toHaveBeenCalledWith('owner@demo.pharmaflow.local', 'secret');
});

it('shows a generic error for bad credentials and a rate-limit message for 429', async () => {
  login.mockRejectedValueOnce(new ApiError(401, 'Invalid'));
  renderPage();
  await userEvent.type(screen.getByLabelText(ar.auth.email), 'a@b.co');
  await userEvent.type(screen.getByLabelText(ar.auth.password), 'x');
  await userEvent.click(screen.getByRole('button', { name: ar.auth.submit }));
  expect(await screen.findByRole('alert')).toHaveTextContent(ar.auth.invalid);
  login.mockRejectedValueOnce(new ApiError(429, 'Too many'));
  await userEvent.click(screen.getByRole('button', { name: ar.auth.submit }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(ar.auth.tooMany));
});
