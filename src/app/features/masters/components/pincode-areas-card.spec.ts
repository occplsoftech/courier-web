import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PincodeAreaRow } from '@core/models/master.model';
import { NotificationService } from '@core/services/notification.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { MasterDataService } from '../master-data.service';
import { PincodeAreasCard } from './pincode-areas-card';

const row: PincodeAreaRow = { id: 'l1', areaId: 'a1', areaName: 'Shivajinagr', cityName: 'Pune', primary: true,
  odaApplicable: false, odaAmount: null, serviceable: true };

describe('PincodeAreasCard — edit area name', () => {
  const service = { pincodeAreas: vi.fn(() => of([row])), renamePincodeArea: vi.fn(), updatePincodeAreaOda: vi.fn() };
  const dialogs = { prompt: vi.fn() };
  const notify = { success: vi.fn(), error: vi.fn() };

  const render = (canWrite = true) => {
    TestBed.configureTestingModule({ providers: [{ provide: MasterDataService, useValue: service },
      { provide: DialogService, useValue: dialogs }, { provide: NotificationService, useValue: notify }] });
    const f = TestBed.createComponent(PincodeAreasCard);
    f.componentRef.setInput('pincodeId', 'p1');
    f.componentRef.setInput('canWrite', canWrite);
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement };
  };
  const press = (canWrite = true) => {
    const { f, el } = render(canWrite);
    el.querySelector<HTMLButtonElement>('.pa__edit')!.click();
    f.detectChanges();
    return el.querySelector('.pa__area')!.textContent;
  };

  beforeEach(() => { vi.clearAllMocks(); });

  it('saves the new name and shows it', () => {
    dialogs.prompt.mockReturnValue(of('Shivaji Nagar'));
    service.renamePincodeArea.mockReturnValue(of({ ...row, areaName: 'Shivaji Nagar' }));
    expect(press()).toContain('Shivaji Nagar');
    expect(dialogs.prompt.mock.calls[0][0].value).toBe('Shivajinagr');
    expect(service.renamePincodeArea).toHaveBeenCalledWith('p1', 'l1', 'Shivaji Nagar');
    expect(notify.success).toHaveBeenCalled();
  });

  it('sends nothing when cancelled or unchanged', () => {
    dialogs.prompt.mockReturnValue(of(undefined));
    press();
    TestBed.resetTestingModule();
    dialogs.prompt.mockReturnValue(of('Shivajinagr'));
    press();
    expect(service.renamePincodeArea).not.toHaveBeenCalled();
  });

  it('keeps the old name and says why when the server refuses', () => {
    dialogs.prompt.mockReturnValue(of('Deccan'));
    service.renamePincodeArea.mockReturnValue(throwError(() => ({ error: { message: 'Area name already exists' } })));
    expect(press()).toContain('Shivajinagr');
    expect(notify.error).toHaveBeenCalledWith('Area name already exists');
  });

  it('says so when an older server ignores the name', () => {
    dialogs.prompt.mockReturnValue(of('Deccan'));
    service.renamePincodeArea.mockReturnValue(of(row));
    press();
    expect(notify.success).not.toHaveBeenCalled();
    expect(notify.error).toHaveBeenCalled();
  });

  it('has no button for someone who may not change areas', () => {
    expect(render(false).el.querySelector('.pa__edit')).toBeNull();
  });
});
