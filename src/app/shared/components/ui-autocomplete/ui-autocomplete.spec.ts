import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { SelectOption } from '../ui-select/ui-select';
import { UiAutocomplete } from './ui-autocomplete';

const opt = (name: string, code: string): SelectOption => ({ value: code, label: `${name} (${code})` });
const num = (i: number) => String(i).padStart(4, '0');

describe('UiAutocomplete', () => {
  /** 100 customers A to Z whose codes all start with OCCPL, then the two that are really named OCCPL. */
  const customers = [
    ...Array.from({ length: 100 }, (_, i) => opt(`Acme ${num(i)}`, `OCCPL${num(i)}`)),
    opt('OCCPL LOGISTICS - LATUR(UMATE)', 'OCCPL0163'),
    opt('OCCPL LOGISTICS - PUNE BHIWANDI', 'OCCPL0161'),
    opt('Zed Traders', 'OCCPL0900')
  ];

  function search(text: string, options = customers) {
    const fixture = TestBed.createComponent(UiAutocomplete);
    fixture.componentRef.setInput('control', new FormControl(''));
    fixture.componentRef.setInput('options', options);
    fixture.detectChanges();
    const c = fixture.componentInstance as unknown as {
      query: { set(v: string): void }; filtered(): SelectOption[]; hidden(): number;
    };
    c.query.set(text);
    return { labels: c.filtered().map((o) => o.label), hidden: c.hidden() };
  }

  it('lists names that match before customers that match only by code', () => {
    expect(search('occpl').labels.slice(0, 3)).toEqual([
      'OCCPL LOGISTICS - LATUR(UMATE) (OCCPL0163)', 'OCCPL LOGISTICS - PUNE BHIWANDI (OCCPL0161)', 'Acme 0000 (OCCPL0000)']);
  });

  it('lists a name starting with the text before one that only contains it', () => {
    const labels = search('sun', [opt('Aarti Sunrise', 'A1'), opt('Asunta', 'A2'), opt('Sun Pharma', 'S1')]).labels;
    expect(labels).toEqual(['Sun Pharma (S1)', 'Aarti Sunrise (A1)', 'Asunta (A2)']);
  });

  it('matches every typed word, in any order and with extra spaces', () => {
    expect(search('bhiwandi  occpl').labels).toEqual(['OCCPL LOGISTICS - PUNE BHIWANDI (OCCPL0161)']);
  });

  it('still finds a customer by code', () => {
    expect(search('occpl0900').labels).toEqual(['Zed Traders (OCCPL0900)']);
  });

  it('shows 50 at most and says how many more there are', () => {
    const r = search('occpl');
    expect(r.labels.length).toBe(50);
    expect(r.hidden).toBe(53);
    expect(search('zed').hidden).toBe(0);
  });

  it('keeps the given order when nothing is typed', () => {
    expect(search('').labels[0]).toBe('Acme 0000 (OCCPL0000)');
  });
});
