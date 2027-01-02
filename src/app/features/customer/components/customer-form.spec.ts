import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { CreateCustomerRequest } from '@core/models/customer.model';
import { PermissionService } from '@core/auth/permission.service';
import { CustomerForm } from './customer-form';

/**
 * The GST-mandatory-for-BUSINESS rule mirrors the server's `Customer.applyInvariants()` —
 * this is the client-side half of it, so the error surfaces before the round-trip.
 */
describe('CustomerForm — GST is mandatory only for a business customer', () => {
  let fixture: ComponentFixture<CustomerForm>;
  let form: CustomerForm;

  const group = () => (form as unknown as { form: { patchValue: (v: object) => void; get: (n: string) => { valid: boolean } } }).form;

  const emitted = (): CreateCustomerRequest | undefined => {
    let body: CreateCustomerRequest | undefined;
    fixture.componentInstance.saved.subscribe((b) => (body = b as CreateCustomerRequest));
    (form as unknown as { submit: () => void }).submit();
    return body;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CustomerForm],
      providers: [provideNoopAnimations(), { provide: PermissionService, useValue: { hasRole: () => true } }]
    });
    fixture = TestBed.createComponent(CustomerForm);
    fixture.componentRef.setInput('mode', 'create');
    form = fixture.componentInstance;
    fixture.detectChanges();

    group().patchValue({
      firstName: 'Asha', lastName: 'Shah', mobile: '9876543210'
    });
  });

  it('accepts an individual customer with no GST', () => {
    group().patchValue({ customerType: 'INDIVIDUAL' });
    fixture.detectChanges();

    const body = emitted();
    expect(body).toBeDefined();
    expect(body!.gstNumber).toBeNull();
  });

  it('refuses to submit a business customer with a blank GST', () => {
    group().patchValue({ customerType: 'BUSINESS' });
    fixture.detectChanges();

    expect(emitted()).toBeUndefined();
  });

  it('accepts a business customer once a valid GSTIN is supplied, uppercased', () => {
    group().patchValue({ customerType: 'BUSINESS', gstNumber: '27abcde1234f1z5' });
    fixture.detectChanges();

    const body = emitted();
    expect(body).toBeDefined();
    expect(body!.gstNumber).toBe('27ABCDE1234F1Z5');
  });

  it('generates no code client-side — a blank customerCode is sent as null', () => {
    group().patchValue({ customerType: 'INDIVIDUAL' });
    fixture.detectChanges();

    expect(emitted()!.customerCode).toBeNull();
  });

  it('a business customer carries its zone type (Default unless Customize is chosen); an individual does not', () => {
    let picked: string | undefined;
    fixture.componentInstance.zoneTypePicked.subscribe((z) => (picked = z));
    group().patchValue({ customerType: 'BUSINESS', gstNumber: '27ABCDE1234F1Z5' });
    fixture.detectChanges();
    expect(emitted()).toBeDefined();
    expect(picked).toBe('DEFAULT');

    (form as unknown as { zoneType: { set: (v: string) => void } }).zoneType.set('CUSTOMIZE');
    emitted();
    expect(picked).toBe('CUSTOMIZE');

    picked = undefined;
    group().patchValue({ customerType: 'INDIVIDUAL' });
    fixture.detectChanges();
    emitted();
    expect(picked).toBeUndefined();
  });
});

describe('CustomerForm — the customer code can be changed on edit', () => {
  let fixture: ComponentFixture<CustomerForm>;
  const existing = {
    id: 'c1', customerCode: 'OCCPL0013', customerType: 'BUSINESS', companyName: 'Acme',
    firstName: 'Asha', lastName: 'Shah', mobile: '9876543210', gstNumber: '27ABCDE1234F1Z5',
    whatsappEnabled: true, smsEnabled: true, emailEnabled: true, version: 4
  };

  const form = () => fixture.componentInstance as unknown as {
    form: { patchValue: (v: object) => void; get: (n: string) => { value: string } }; submit: () => void };
  const emitted = (): Record<string, unknown> | undefined => {
    let body: Record<string, unknown> | undefined;
    fixture.componentInstance.saved.subscribe((b) => (body = b as unknown as Record<string, unknown>));
    form().submit();
    return body;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [CustomerForm], providers: [provideNoopAnimations(), { provide: PermissionService, useValue: { hasRole: () => true } }] });
    fixture = TestBed.createComponent(CustomerForm);
    fixture.componentRef.setInput('mode', 'edit');
    fixture.componentRef.setInput('customer', existing);
    fixture.detectChanges();
  });

  it('shows the current code in an editable field and sends it back unchanged', () => {
    expect(form().form.get('customerCode').value).toBe('OCCPL0013');
    expect(fixture.nativeElement.querySelector('[data-code-hint]')).toBeNull();
    const body = emitted();
    expect(body!['customerCode']).toBe('OCCPL0013');
    expect(body!['version']).toBe(4);
  });

  it('sends a new code and warns that only new shipments use it', () => {
    form().form.patchValue({ customerCode: 'ACME01' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-code-hint]')?.textContent).toContain('keep their numbers');
    expect(emitted()!['customerCode']).toBe('ACME01');
  });

  it('sends the From pincode for booking, and blank to go back to the billing pincode', () => {
    form().form.patchValue({ fromPincode: ' 411019 ' });
    expect(emitted()).toBeUndefined(); // spaces are not a pincode
    form().form.patchValue({ fromPincode: '411019' });
    expect(emitted()!['fromPincode']).toBe('411019');
    form().form.patchValue({ fromPincode: '' });
    expect(emitted()!['fromPincode']).toBe('');
  });

  it('sends the billing name, and blank to go back to the company name', () => {
    form().form.patchValue({ billingName: ' Acme Traders Pvt Ltd ' });
    expect(emitted()!['billingName']).toBe('Acme Traders Pvt Ltd');
    form().form.patchValue({ billingName: '' });
    expect(emitted()!['billingName']).toBe('');
  });

  it('sends the From address for booking apart from the billing address', () => {
    form().form.patchValue({ billingAddressLine1: 'Head Office', fromAddress: ' Gate 4, Bhosari ' });
    expect(emitted()).toMatchObject({ billingAddressLine1: 'Head Office', fromAddress: 'Gate 4, Bhosari' });
  });

  it('a cleared code is sent as null, which keeps the current code', () => {
    form().form.patchValue({ customerCode: '' });
    expect(emitted()!['customerCode']).toBeNull();
  });
});

describe('CustomerForm — GST % on invoices', () => {
  const setup = (admin: boolean, gstPercentage: number | null) => {
    TestBed.configureTestingModule({
      imports: [CustomerForm],
      providers: [provideNoopAnimations(), { provide: PermissionService, useValue: { hasRole: (r: string) => admin && r === 'COMPANY_ADMIN' } }]
    });
    const fixture = TestBed.createComponent(CustomerForm);
    fixture.componentRef.setInput('mode', 'edit');
    fixture.componentRef.setInput('customer', { id: 'c1', customerType: 'BUSINESS', firstName: 'Asha', lastName: 'Shah', mobile: '9876543210',
      gstNumber: '27ABCDE1234F1Z5', version: 1, addresses: [], gstPercentage });
    fixture.detectChanges();
    const f = fixture.componentInstance as unknown as { form: { get: (n: string) => { setValue: (v: unknown) => void; disabled: boolean; valid: boolean } }; submit: () => void };
    let body: CreateCustomerRequest | undefined;
    fixture.componentInstance.saved.subscribe((b) => (body = b as CreateCustomerRequest));
    return { fixture, gst: f.form.get('gstPercentage'), save: () => { f.submit(); return body; } };
  };

  it('a company admin sets it, 0 included, and clears it back to the company rate', () => {
    const { gst, save } = setup(true, 12);
    expect(save()!.gstPercentage).toBe(12);
    gst.setValue(0);
    expect(save()!.gstPercentage).toBe(0);
    gst.setValue('');
    expect(save()!.gstPercentage).toBeNull();
  });

  it('refuses a rate outside 0 to 100 or with more than 2 decimals', () => {
    const { gst } = setup(true, null);
    for (const bad of [-1, 101, 5.125]) { gst.setValue(bad); expect(gst.valid).toBe(false); }
    gst.setValue(5.5);
    expect(gst.valid).toBe(true);
  });

  it('anyone else sees it locked, and saving keeps the stored rate', () => {
    const { fixture, gst, save } = setup(false, 5);
    expect(gst.disabled).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Only a company admin');
    expect(save()!.gstPercentage).toBe(5);
  });
});
