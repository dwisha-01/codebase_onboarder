import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { apiKeyHeaders, getApiKey, setApiKey } from '@/lib/api-key';
import { ApiKeySettings } from './api-key-settings';

afterEach(() => setApiKey(null));

describe('API key', () => {
  it('is stored in this browser and sent as x-api-key', () => {
    expect(apiKeyHeaders()).toEqual({});
    setApiKey('key-1234567890abcdef');
    expect(getApiKey()).toBe('key-1234567890abcdef');
    expect(apiKeyHeaders()).toEqual({ 'x-api-key': 'key-1234567890abcdef' });
  });

  it('can be saved and removed on the System page', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ApiKeySettings />
      </QueryClientProvider>,
    );
    expect(screen.getByText('No key saved.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Key'), {
      target: { value: '  secret-key-0123456789  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    expect(getApiKey()).toBe('secret-key-0123456789');
    expect(screen.getByText('A key is saved in this browser.')).toBeInTheDocument();
    expect(screen.getByLabelText('Replace the saved key')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(getApiKey()).toBeNull();
  });
});
