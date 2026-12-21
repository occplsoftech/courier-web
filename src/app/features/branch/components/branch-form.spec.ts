import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { CreateBranchRequest } from '@core/models/branch.model';
import { BranchForm } from './branch-form';

/**
 * The create payload is what matters here: one submit has to carry the branch *and* its
 * user, and an untouched user section has to serialise as an absent block rather than an
 * object full of nulls — the two mean different things to a reader, even though the
 * backend treats them alike.
 */
describe('BranchForm — the branchUser block', () => {
  let fixture: ComponentFixture<BranchForm>;
  let form: BranchForm;

  const emitted = (): CreateBranchRequest => {
    let body: CreateBranchRequest | undefined;
    fixture.componentInstance.saved.subscribe((b) => (body = b as CreateBranchRequest));
    (form as unknown as { submit: () => void }).submit();
    expect(body).toBeDefined();
    return body!;
  };

  const group = () => (form as unknown as { form: { patchValue: (v: object) => void } }).form;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [BranchForm],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations()]
    });
    fixture = TestBed.createComponent(BranchForm);
    fixture.componentRef.setInput('mode', 'create');
    form = fixture.componentInstance;
    fixture.detectChanges();

    group().patchValue({
      branchCode: 'LATUR', branchName: 'Latur', branchType: 'BRANCH'
    });
  });

  it('omits the block entirely when the user section is untouched', () => {
    expect(emitted().branchUser).toBeNull();
  });

  it('sends what was typed, trimmed', () => {
    group().patchValue({
      branchUser: {
        email: '  latur@legacy.test ', firstName: ' Asha ', lastName: '', mobile: '',
        password: ' Str0ng#Pass1 '
      }
    });

    expect(emitted().branchUser).toEqual({
      email: 'latur@legacy.test', firstName: 'Asha', lastName: null, mobile: null,
      password: 'Str0ng#Pass1'
    });
  });

  it('sends a partial block — one filled field is still a choice', () => {
    group().patchValue({ branchUser: { email: 'latur@legacy.test' } });

    const block = emitted().branchUser!;
    expect(block.email).toBe('latur@legacy.test');
    expect(block.password).toBeNull();
  });

  it('refuses to submit an invalid login address', () => {
    group().patchValue({ branchUser: { email: 'not-an-address' } });

    let called = false;
    form.saved.subscribe(() => (called = true));
    (form as unknown as { submit: () => void }).submit();

    expect(called).toBe(false);
  });

  it('caps every mobile field at 12 digits and refuses a longer one that was typed (IS022)', () => {
    const inputs = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('input[type=tel]'));
    expect(inputs.length).toBeGreaterThanOrEqual(2);
    for (const i of inputs) expect(i.getAttribute('maxlength')).toBe('12');

    const mobile = (form as unknown as { form: { get: (k: string) => { setValue: (v: string) => void; markAsDirty: () => void;
      updateValueAndValidity: () => void; errors: unknown } } }).form.get('mobile');
    mobile.markAsDirty();
    mobile.setValue('9198765432101');
    expect(mobile.errors).toEqual({ mobile: true });
    let called = false;
    form.saved.subscribe(() => (called = true));
    (form as unknown as { submit: () => void }).submit();
    expect(called).toBe(false);

    mobile.setValue('919876543210');
    expect(mobile.errors).toBeNull();
  });
});
