import { inboundCfop } from './entry-note';

describe('inbound purchase CFOP', () => {
  it('uses the internal purchase code when the supplier is in the same state', () => {
    expect(inboundCfop('SP', 'sp')).toBe('1102');
    expect(inboundCfop(null, 'SP')).toBe('1102');
  });

  it('uses the interstate purchase code when the states differ', () => {
    expect(inboundCfop('MG', 'SP')).toBe('2102');
  });
});
