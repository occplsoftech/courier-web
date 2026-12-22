import { matchCustomers } from './sender-picker';

describe('matchCustomers', () => {
  const all = [{ id: '1', name: 'ABC Traders', code: 'TACO1' }, { id: '2', name: 'Shree Taco Foods', code: 'X2' }, { id: '3', name: 'TACO Air Systems - Moshi', code: 'X3' }];

  it('lists names starting with the text first, then names containing it, then codes', () => {
    expect(matchCustomers(all, 'taco').map((c) => c.id)).toEqual(['3', '2', '1']);
  });
  it('matches words in any order, and lists everyone when nothing is typed', () => {
    expect(matchCustomers(all, 'moshi taco').map((c) => c.id)).toEqual(['3']);
    expect(matchCustomers(all, ' ')).toHaveLength(3);
    expect(matchCustomers(all, 'zzz')).toEqual([]);
  });
});
