import { describe, expect, it } from 'vitest';

import { ApiError } from './api';
import { describeFailure, detailFor } from './failure';

describe('describeFailure', () => {
  it('hides the technical body of a basic message', () => {
    const message = describeFailure(new Error('E-mail ou senha não conferem.'), 'Não foi possível entrar.');
    expect(message).toBe('E-mail ou senha não conferem.');
    expect(detailFor(message)).toBeNull();
  });

  it('keeps the real exception behind the friendly sentence', () => {
    const message = describeFailure(new TypeError('Cannot read properties of undefined'), 'Não foi possível carregar os dados.');
    expect(message).toBe('Não foi possível carregar os dados.');
    expect(detailFor(message)).toContain('Cannot read properties of undefined');
  });

  it('uses the detail already prepared for an API failure', () => {
    const error = new ApiError('Erro interno do servidor. Tente de novo.', 500, 'INTERNAL', 'HTTP 500\nMensagem: boom');
    const message = describeFailure(error, 'Não foi possível carregar os dados.');
    expect(message).toBe('Erro interno do servidor. Tente de novo.');
    expect(detailFor(message)).toContain('HTTP 500');
  });
});
