import { reportCity } from './report-city';

describe('reportCity', () => {
  it('shows the city without its area', () => {
    expect(reportCity({ toCity: 'Bibvewadi, Pune City' })).toBe('Pune City');
    expect(reportCity({ toCity: 'Chiplun, Chiplun' })).toBe('Chiplun');
    expect(reportCity({ toCity: 'Pune City' })).toBe('Pune City');
    expect(reportCity({ toCity: null })).toBe('');
    expect(reportCity(null)).toBe('');
  });

  it('shows an international destination whole', () => {
    expect(reportCity({ toCity: 'TOKYO, Japan', international: { country: 'JP' } })).toBe('TOKYO, Japan');
  });
});
