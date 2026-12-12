import { describe, expect, it } from 'vitest';

import { afterSignIn, authErrorMessage, desktopRequestId } from './auth-messages';

describe('authErrorMessage', () => {
  it('names a taken email, a wrong password and a rate limit', () => {
    expect(authErrorMessage('signup', 422, 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL')).toMatch(/already exists/);
    expect(authErrorMessage('login', 401, 'INVALID_EMAIL_OR_PASSWORD')).toBe('Wrong email or password.');
    expect(authErrorMessage('login', 429)).toMatch(/Too many attempts/);
    expect(authErrorMessage('login', 500)).toBe('Something went wrong. Try again.');
  });
});

describe('desktop continuation', () => {
  it('accepts only a well-formed request id and continues the desktop flow with it', () => {
    const id = 'a'.repeat(43);
    expect(desktopRequestId(id)).toBe(id);
    expect(desktopRequestId('javascript:alert(1)')).toBeNull();
    expect(desktopRequestId(undefined)).toBeNull();
    expect(afterSignIn(id)).toBe(`/desktop/complete?request=${id}`);
    expect(afterSignIn(null)).toBe('/account');
  });
});
