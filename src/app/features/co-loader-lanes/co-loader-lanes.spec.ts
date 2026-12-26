import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { PermissionService } from '@core/auth/permission.service';
import { NotificationService } from '@core/services/notification.service';
import { CoLoaderService } from '@features/manifest/co-loader.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { CoLoaderLaneService, Lane, LaneOption } from './co-loader-lane.service';
import { CoLoaderLanes, termsBody, termsForm } from './co-loader-lanes';

const option = (over: Partial<LaneOption> = {}): LaneOption => ({
  coLoaderId: 'c1', coLoaderName: 'NIGHT BIRD', active: true, rateBasis: 'PER_KG', rate: 6.5, transitDays: 1, departsAt: '21:00', departureDays: [],
  rateCard: true, score: { trips: 4, leftOnTime: 3, due: 3, arrivedOnTime: 3, parcels: 40, shortParcels: 1, damaged: 0, claims: 1, claimAmount: 500 }, ...over });
const lane = (over: Partial<Lane> = {}): Lane => ({
  id: 'l1', from: { id: 'h1', name: 'Pune Hub' }, to: { id: 'h2', name: 'Nagpur Hub' }, laneType: 'METRO', status: 'TRIAL', trialFrom: '2026-12-01',
  trialTrips: 4, trialTripsNeeded: 5, missing: ['4 of 5 trial trips received'], primary: option(),
  backup: option({ coLoaderId: 'c2', coLoaderName: 'SHARMA', rateCard: false }), ...over });

describe('co-loader lanes', () => {
  const svc = { list: vi.fn(), trips: vi.fn(), create: vi.fn(), update: vi.fn(), goLive: vi.fn(), pause: vi.fn(), remove: vi.fn() };
  const notify = { success: vi.fn(), error: vi.fn() };
  const dialogs = { confirm: vi.fn() };
  const coLoaders = { list: vi.fn(() => of([{ id: 'c1', name: 'NIGHT BIRD', active: true }, { id: 'c2', name: 'SHARMA', active: false }, { id: 'c3', name: 'OLD', active: false }])) };
  const masters = { branchDirectory: vi.fn(() => of([{ id: 'h1', branchName: 'Pune Hub', branchCode: 'PH', branchType: 'HUB' }, { id: 'b1', branchName: 'Baner', branchCode: 'BN', branchType: 'BRANCH' }])) };

  function render(rows: Lane[] = [lane()], admin = true) {
    svc.list.mockReturnValue(of(rows));
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: CoLoaderLaneService, useValue: svc }, { provide: NotificationService, useValue: notify },
        { provide: DialogService, useValue: dialogs }, { provide: CoLoaderService, useValue: coLoaders }, { provide: MasterDataService, useValue: masters },
        { provide: PermissionService, useValue: { hasRole: () => admin } }]
    });
    const f = TestBed.createComponent(CoLoaderLanes);
    f.detectChanges();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  }

  beforeEach(() => vi.clearAllMocks());

  it('shows the trial, the scorecard, and a co-loader whose trips will not be priced', () => {
    const { el } = render();
    expect(el.querySelector('[data-missing]')!.textContent).toContain('4 of 5 trial trips received');
    const row = el.querySelector('[data-row=Primary]')!.textContent!;
    expect(row).toContain('75% (3 of 4)');
    expect(row).toContain('100% (3 of 3)');
    expect(row).toContain('₹500');
    expect(el.querySelector('[data-row=Primary] [data-no-card]')).toBeNull();
    expect(el.querySelector('[data-row=Backup] [data-no-card]')).not.toBeNull();
    expect(Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.includes('Make live'))!.disabled).toBe(true);
  });

  it('a hub manager sees the times but no rates, claims or buttons that change a lane', () => {
    const { el } = render([lane({ primary: option({ rate: null, rateCard: null }), backup: null })], false);
    expect(el.textContent).toContain('Departs 21:00');
    expect(el.textContent).not.toContain('₹6');
    expect(el.textContent).not.toContain('Claims');
    expect(el.textContent).not.toContain('Edit');
    expect(coLoaders.list).not.toHaveBeenCalled();
  });

  it('offers hubs only, and switched-off co-loaders only when already on the lane', () => {
    const { c } = render();
    expect(c.hubs().map((h) => h.value)).toEqual(['h1']);
    c.edit(null);
    expect(c.coLoaders().map((x) => x.id)).toEqual(['c1']);
    c.edit(lane());
    expect(c.coLoaders().map((x) => x.id)).toEqual(['c1', 'c2']);
  });

  it('adds a lane with only a primary and keeps the form when it is refused', () => {
    const { c } = render([]);
    c.edit(null);
    const f = c.form()!;
    c.save();
    expect(notify.error).toHaveBeenCalledWith('Choose both hubs.');
    f.fromHubId = 'h1'; f.toHubId = 'h2'; f.primary.coLoaderId = 'c1';
    c.save();
    expect(notify.error).toHaveBeenCalledWith('Enter the rate of the primary co-loader.');
    f.primary.rate = 7;
    svc.create.mockReturnValueOnce(throwError(() => new Error('x')));
    c.save();
    expect(c.form()).not.toBeNull();
    svc.create.mockReturnValueOnce(of(lane()));
    c.save();
    expect(svc.create).toHaveBeenLastCalledWith(expect.objectContaining({ fromHubId: 'h1', toHubId: 'h2', backup: null,
      primary: expect.objectContaining({ coLoaderId: 'c1', rate: 7, transitDays: 1, departsAt: '21:00', departureDays: [] }) }));
    expect(c.form()).toBeNull();
  });

  it('asks before a new primary co-loader puts a live lane back on trial, not for a swap', () => {
    const live = lane({ status: 'LIVE', missing: [] });
    const { c } = render([live]);
    svc.update.mockReturnValue(of(live));
    c.edit(live);
    Object.assign(c.form()!.primary, { coLoaderId: 'c2' });
    Object.assign(c.form()!.backup, { coLoaderId: 'c1' });
    c.save();
    expect(dialogs.confirm).not.toHaveBeenCalled();
    expect(svc.update).toHaveBeenCalledTimes(1);

    c.edit(live);
    c.form()!.primary.coLoaderId = 'c3';
    dialogs.confirm.mockReturnValueOnce(of(false));
    c.save();
    expect(svc.update).toHaveBeenCalledTimes(1);
  });

  it('days: all ticked is every day, none ticked is refused', () => {
    const f = { ...termsForm(option({ departureDays: ['MONDAY', 'FRIDAY'] })) };
    expect(termsBody(f, 'primary')).toMatchObject({ departureDays: ['MONDAY', 'FRIDAY'] });
    f.days = {};
    expect(termsBody(f, 'primary')).toBe('Tick at least one departure day of the primary co-loader.');
    expect(termsBody(termsForm(null), 'backup')).toBeNull();
  });
});
