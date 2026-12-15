import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { describe, expect, it } from 'vitest';
import { firstValueFrom } from 'rxjs';
import { SentMessageService, statusOf } from './sent-messages';

describe('SentMessageService', () => {
  it('asks for the sent messages with only the filters that are set', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const service = TestBed.inject(SentMessageService);
    const http = TestBed.inject(HttpTestingController);

    const got = firstValueFrom(service.search({ channel: 'SMS', q: '', from: '2026-12-01' }, { page: 0, size: 25, sort: 'sentAt,desc' }));
    const req = http.expectOne((r) => r.url.endsWith('/communication/sent-messages'));
    expect(req.request.params.get('channel')).toBe('SMS');
    expect(req.request.params.get('from')).toBe('2026-12-01');
    expect(req.request.params.has('q')).toBe(false);
    expect(req.request.params.get('sort')).toBe('sentAt,desc');
    req.flush({ success: true, data: { content: [], page: 0, size: 25, totalElements: 0, totalPages: 0, first: true, last: true, hasNext: false } });
    expect((await got).content).toEqual([]);
    http.verify();
  });
});

describe('statusOf', () => {
  it('says Failed, Not sent for a log-only channel, or Sent', () => {
    expect(statusOf({ status: 'FAILED', logOnly: false }).label).toBe('Failed');
    expect(statusOf({ status: 'SENT', logOnly: true }).label).toBe('Not sent');
    expect(statusOf({ status: 'SENT', logOnly: false })).toEqual({ label: 'Sent', tone: 'success' });
  });
});

describe('Sent Messages access', () => {
  it('lets admins in by role and anyone else only with SENT_MESSAGE_READ', async () => {
    const { PermissionService } = await import('@core/auth/permission.service');
    const { AuthService } = await import('@core/auth/auth.service');
    const { signal } = await import('@angular/core');
    const roles = signal<string[]>([]);
    const permissions = signal<string[]>([]);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: AuthService, useValue: { roles, permissions } }] });
    const perm = TestBed.inject(PermissionService);
    const req = { permissions: ['SENT_MESSAGE_READ'], orRoles: ['COMPANY_ADMIN', 'SUPER_ADMIN'] };

    roles.set(['BRANCH_MANAGER']);
    expect(perm.canAccess(req)).toBe(false);
    permissions.set(['SENT_MESSAGE_READ']);
    expect(perm.canAccess(req)).toBe(true);
    permissions.set([]);
    roles.set(['COMPANY_ADMIN']);
    expect(perm.canAccess(req)).toBe(true);
    roles.set(['SUPER_ADMIN']);
    expect(perm.canAccess(req)).toBe(true);
  });
});
