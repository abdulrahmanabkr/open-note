import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';

export interface FormGuardPayload {
  turnstileToken?: string;
  formToken?: string;
  websiteUrl?: string;
}

interface FormTokenResponse {
  token: string;
  issuedAt: number;
}

/**
 * Fetches a signed form timestamp when the form mounts. Submitting it lets the
 * API reject bots that post immediately without waiting for a human to fill the
 * form. The token is refreshed automatically after a failed submit.
 */
export function useFormToken() {
  const [formToken, setFormToken] = useState('');

  const fetchToken = useCallback(async () => {
    const data = await api.get<FormTokenResponse>('/form-token');
    setFormToken(data.token);
    return data.token;
  }, []);

  useEffect(() => {
    let active = true;
    api
      .get<FormTokenResponse>('/form-token')
      .then((data) => {
        if (active) setFormToken(data.token);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const ensureToken = useCallback(async () => {
    if (formToken) return formToken;
    return fetchToken();
  }, [formToken, fetchToken]);

  const refresh = useCallback(() => {
    setFormToken('');
    void fetchToken().catch(() => undefined);
  }, [fetchToken]);

  return { formToken, ensureToken, refresh };
}
