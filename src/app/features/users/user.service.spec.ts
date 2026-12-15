import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { describe, expect, it } from 'vitest';
import { UserService } from './user.service';

const page = (n: number, total: number, ids: string[]) => ({ success: true, data: {
  content: ids.map((id) => ({ id, displayName: id })), page: n, size: 100, totalElements: 250, totalPages: total, first: n === 0, last: n === total - 1 } });

describe('UserService.listAll', () => {
  it('reads every page (the server gives at most 100) and joins them, so pickers list everyone', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const svc = TestBed.inject(UserService);
    const http = TestBed.inject(HttpTestingController);
    let got: string[] = [];
    svc.listAll({ status: 'ACTIVE', sort: 'firstName,asc' } as never).subscribe((p) => (got = p.content.map((u) => u.id)));
    const first = http.expectOne((r) => r.url.endsWith('/users') && r.params.get('page') === '0');
    expect(first.request.params.get('size')).toBe('100');
    expect(first.request.params.get('status')).toBe('ACTIVE');
    first.flush(page(0, 3, ['a', 'b']));
    http.expectOne((r) => r.params.get('page') === '1').flush(page(1, 3, ['c']));
    http.expectOne((r) => r.params.get('page') === '2').flush(page(2, 3, ['mohan']));
    expect(got).toEqual(['a', 'b', 'c', 'mohan']);
  });

  it('one page: no further requests', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const svc = TestBed.inject(UserService);
    const http = TestBed.inject(HttpTestingController);
    let n = 0;
    svc.listAll().subscribe((p) => (n = p.content.length));
    http.expectOne((r) => r.url.endsWith('/users')).flush(page(0, 1, ['a']));
    http.verify();
    expect(n).toBe(1);
  });
});

describe('UserService.changeEmail', () => {
  it('PATCHes the new email to /users/{id}/email', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const svc = TestBed.inject(UserService);
    const http = TestBed.inject(HttpTestingController);
    svc.changeEmail('u1', 'new@occpl.test').subscribe();
    const req = http.expectOne((r) => r.url.endsWith('/users/u1/email'));
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ email: 'new@occpl.test' });
    req.flush({ success: true, data: { id: 'u1', email: 'new@occpl.test' } });
    http.verify();
  });
});
