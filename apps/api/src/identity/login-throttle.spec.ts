import { HttpException } from '@nestjs/common';

import { assertLoginAllowed, recordLoginFailure, recordLoginSuccess, resetLoginThrottle } from './login-throttle';

describe('login throttle', () => {
  beforeEach(() => resetLoginThrottle());

  it('blocks an email after eight failures inside the window', () => {
    const now = 1_000;
    for (let attempt = 0; attempt < 8; attempt += 1) recordLoginFailure('dona@loja.test', now);
    expect(() => assertLoginAllowed('dona@loja.test', now + 1)).toThrow(HttpException);
  });

  it('allows the email again after a successful login', () => {
    const now = 1_000;
    for (let attempt = 0; attempt < 8; attempt += 1) recordLoginFailure('dona@loja.test', now);
    recordLoginSuccess('dona@loja.test');
    expect(() => assertLoginAllowed('dona@loja.test', now + 1)).not.toThrow();
  });
});