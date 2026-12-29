import { packageTypeOf, savedKind } from './package-kind';

describe('package kind', () => {
  const options = [{ value: 'd', label: 'Document (DOC)' }, { value: 'l', label: 'Laptop (LAPTOP)' }, { value: 'n', label: 'Non Document (NONDOC)' }];

  it('finds the package type of each kind', () => {
    expect(packageTypeOf('DOCUMENT', options)).toBe('d');
    expect(packageTypeOf('PARCEL', options)).toBe('n');
    expect(packageTypeOf('LAPTOP', options)).toBe('l');
    expect(packageTypeOf('LAPTOP', [options[0], options[2]])).toBeNull();
  });

  it('knows the kind a shipment was saved as', () => {
    expect(savedKind({ document: true })).toBe('DOCUMENT');
    expect(savedKind({ document: false })).toBe('PARCEL');
    expect(savedKind({ document: false, laptop: true })).toBe('LAPTOP');
  });
});
