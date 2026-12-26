import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { PermissionService } from '@core/auth/permission.service';
import { NotificationService } from '@core/services/notification.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { FranchiseOnboarding, stepBody, stepForm, toLocalInput } from './franchise-onboarding';
import { PartnerApplicationService } from './partner-application.service';
import { CoLoaderLaneService } from '@features/co-loader-lanes/co-loader-lane.service';
import { Onboarding, OnboardingStepView } from './partner-application.models';

const step = (s: Partial<OnboardingStepView> & Pick<OnboardingStepView, 'step' | 'state'>): OnboardingStepView =>
  ({ label: s.step, items: [{ code: 'A', label: 'First', checked: false }, { code: 'B', label: 'Second', checked: true }], canReopen: false, ...s });

const DATA: Onboarding = {
  termsPending: true,
  steps: [step({ step: 'SCREENING', state: 'DONE', label: 'Screening call', completedByName: 'Asha', completedAt: '2026-12-24T05:00:00Z' }),
    step({ step: 'COMMERCIAL_TERMS', state: 'READY', label: 'Commercial terms' }),
    step({ step: 'GO_LIVE', state: 'WAITING', label: 'Go-live', waitingFor: 'All three departments must approve first.' })]
};

describe('franchise onboarding', () => {
  const service = { onboarding: vi.fn(), saveOnboardingStep: vi.fn(), reopenOnboardingStep: vi.fn() };
  const notify = { success: vi.fn(), error: vi.fn() };
  const dialogs = { prompt: vi.fn() };
  const lanes = { route: vi.fn() };

  async function render(canUpdate = true, data: Onboarding = DATA) {
    service.onboarding.mockReturnValue(of(data));
    TestBed.configureTestingModule({
      imports: [FranchiseOnboarding],
      providers: [provideRouter([]), { provide: PartnerApplicationService, useValue: service }, { provide: NotificationService, useValue: notify },
        { provide: DialogService, useValue: dialogs }, { provide: CoLoaderLaneService, useValue: lanes }, { provide: PermissionService, useValue: { hasRole: () => true } }]
    });
    const f = TestBed.createComponent(FranchiseOnboarding);
    f.componentRef.setInput('applicationId', 'a1');
    f.componentRef.setInput('canUpdate', canUpdate);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f;
  }

  beforeEach(() => vi.clearAllMocks());

  it('opens the first step to do and counts the finished ones', async () => {
    const el = (await render()).nativeElement as HTMLElement;
    expect(el.querySelector('[data-count]')!.textContent).toContain('1 of 3 done');
    expect(el.querySelector('[data-onboarding=COMMERCIAL_TERMS] [data-margin]')).not.toBeNull();
    expect(el.querySelector('[data-onboarding=SCREENING] .step__body')).toBeNull();
  });

  it('the go-live step shows the co-loader lanes into the hub, and still works when they cannot be read', async () => {
    const goLive = step({ step: 'GO_LIVE', state: 'READY', label: 'Go-live' });
    lanes.route.mockReturnValueOnce(of({ hub: 'Nagpur Hub', ready: false, lanes: [
      { fromHub: 'Pune Hub', status: 'TRIAL', coLoader: 'NIGHT BIRD', transitDays: 1, departsAt: '21:00', trialTrips: 2, trialTripsNeeded: 5 }] }));
    const f = await render(true, { ...DATA, steps: [goLive] });
    expect(lanes.route).not.toHaveBeenCalled();
    f.componentRef.setInput('branchId', 'b1');
    f.componentInstance.toggle(goLive);
    f.componentInstance.toggle(goLive);
    f.detectChanges();
    expect(f.nativeElement.querySelector('[data-route]').textContent).toContain('From Pune Hub: on trial, 2 of 5 trips, NIGHT BIRD, 1 day, departs 21:00');

    lanes.route.mockReturnValueOnce(throwError(() => new Error('x')));
    f.componentInstance.toggle(goLive);
    f.componentInstance.toggle(goLive);
    f.detectChanges();
    expect(f.nativeElement.querySelector('[data-route]')).toBeNull();
    expect(f.nativeElement.querySelector('[data-finish]')).not.toBeNull();
  });

  it('finishing sends the checklist and terms, tells the page, and a refusal keeps what was typed', async () => {
    const f = await render();
    const c = f.componentInstance;
    const changed = vi.fn();
    c.changed.subscribe(changed);
    c.form()!.checked['A'] = true;
    c.form()!.margin = 0;
    c.form()!.deposit = 25000;
    service.saveOnboardingStep.mockReturnValueOnce(throwError(() => new Error('x')));
    c.save(DATA.steps[1], true);
    expect(notify.error).toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
    expect(c.form()!.deposit).toBe(25000);

    service.saveOnboardingStep.mockReturnValueOnce(of(DATA));
    c.save(DATA.steps[1], true);
    expect(service.saveOnboardingStep).toHaveBeenLastCalledWith('a1', 'COMMERCIAL_TERMS',
      expect.objectContaining({ checkedItems: ['A', 'B'], marginPercent: 0, depositAmount: 25000, complete: true }));
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('a waiting step says why, and a reader without the permission gets no form', async () => {
    const f = await render(false);
    f.componentInstance.toggle(DATA.steps[2]);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[data-waiting]')!.textContent).toContain('All three departments');
    f.componentInstance.toggle(DATA.steps[1]);
    f.detectChanges();
    expect(el.querySelector('[data-finish]')).toBeNull();
    expect(el.querySelector('.items')).not.toBeNull();
  });

  it('reopening needs a reason', async () => {
    const f = await render();
    dialogs.prompt.mockReturnValueOnce(of(null));
    f.componentInstance.reopen(DATA.steps[0]);
    expect(service.reopenOnboardingStep).not.toHaveBeenCalled();
    dialogs.prompt.mockReturnValueOnce(of('Wrong hub'));
    service.reopenOnboardingStep.mockReturnValueOnce(of(DATA));
    f.componentInstance.reopen(DATA.steps[0]);
    expect(service.reopenOnboardingStep).toHaveBeenCalledWith('a1', 'SCREENING', 'Wrong hub');
  });

  it('a planned time survives the form unchanged, and blanks are sent as null', () => {
    const iso = '2026-12-26T09:30:00.000Z';
    const f = stepForm(step({ step: 'INTERVIEW', state: 'READY', scheduledAt: iso }), DATA);
    expect(stepBody(f, false).scheduledAt).toBe(iso);
    expect(toLocalInput(null)).toBe('');
    expect(stepBody({ ...f, scheduledAt: '', note: '  ' }, false)).toEqual(expect.objectContaining(
      { scheduledAt: null, note: null, marginPercent: null, agreementSignedOn: null, checkedItems: ['B'], complete: false }));
  });
});
