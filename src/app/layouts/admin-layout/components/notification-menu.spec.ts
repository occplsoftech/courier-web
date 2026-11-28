import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { NotificationFeedService } from '@core/services/notification-feed.service';
import { NotificationMenu } from './notification-menu';

function create() {
  const router = { navigate: vi.fn(), navigateByUrl: vi.fn() };
  const feed = { markRead: vi.fn() };
  TestBed.configureTestingModule({
    providers: [{ provide: Router, useValue: router }, { provide: NotificationFeedService, useValue: feed }]
  });
  const menu = TestBed.runInInjectionContext(() => new NotificationMenu());
  return { menu, router, feed };
}

const base = { title: 't', message: 'm', createdAt: '2026-11-28T12:00:00Z', read: false, icon: 'payments' };

describe('NotificationMenu.open', () => {
  it('opens a cash handover notification on the Cash handovers tab and marks it read', () => {
    const { menu, router, feed } = create();
    menu.open({ ...base, id: 'n1', link: '/reports/user-performance?tab=handovers' });
    expect(feed.markRead).toHaveBeenCalledWith('n1');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/reports/user-performance?tab=handovers');
  });

  it('still opens tickets and follow-ups by id', () => {
    const { menu, router } = create();
    menu.open({ ...base, id: 'n2', ticketId: 't1' });
    expect(router.navigate).toHaveBeenCalledWith(['/support/tickets', 't1']);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });
});
