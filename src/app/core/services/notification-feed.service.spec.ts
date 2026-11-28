import { describe, expect, it } from 'vitest';
import { AppNotification as TicketNotification, NotificationType } from '@core/models/ticket.model';
import { CASH_HANDOVERS_LINK, toFeedItem } from './notification-feed.service';

function raw(type: NotificationType, over: Partial<TicketNotification> = {}): TicketNotification {
  return { id: 'n1', companyId: 'c', recipientUserId: 'u', type, title: 't', message: 'm', ticketId: null,
    followUpId: null, read: false, createdAt: '2026-11-28T12:00:00Z', ...over };
}

describe('toFeedItem', () => {
  it('links every cash handover notification to the Cash handovers tab, with its own icon and colour', () => {
    const submitted = toFeedItem(raw('CASH_HANDOVER_SUBMITTED'));
    expect(submitted.link).toBe(CASH_HANDOVERS_LINK);
    expect(submitted.icon).toBe('payments');
    expect(toFeedItem(raw('CASH_HANDOVER_APPROVED')).level).toBe('success');
    expect(toFeedItem(raw('CASH_HANDOVER_REJECTED')).level).toBe('error');
    expect(toFeedItem(raw('CASH_HANDOVER_VOIDED')).link).toBe('/reports/user-performance?tab=handovers');
  });

  it('leaves ticket and follow-up notifications without a link', () => {
    expect(toFeedItem(raw('TICKET_ASSIGNED', { ticketId: 't1' })).link).toBeNull();
    expect(toFeedItem(raw('FOLLOWUP_DUE_TODAY', { followUpId: 'f1' })).link).toBeNull();
  });
});
