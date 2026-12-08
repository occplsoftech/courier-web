import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { BusCrossingPick, BusDepot } from '@core/models/bus-depot.model';
import { BusCrossingEditor } from './bus-crossing-editor';
import { BusDepotService } from './bus-depot.service';

const depot = (id: string, branchId: string) => ({ id, branchId, depotCode: id, depotName: id, depotType: 'BUS_DEPOT', status: 'ACTIVE' }) as BusDepot;

describe('BusCrossingEditor opened on a saved crossing', () => {
  const make = (initial: BusCrossingPick, depots = [depot('pune', 'b1'), depot('mumbai', 'b2'), depot('nagpur', 'b3')]) => {
    TestBed.configureTestingModule({ providers: [provideNoopAnimations(),
      { provide: BusDepotService, useValue: { list: () => of(depots), crossingLookup: () => of([]) } }] });
    const fx = TestBed.createComponent(BusCrossingEditor);
    fx.componentRef.setInput('fromBranchId', 'b1');
    fx.componentRef.setInput('toBranchId', null);
    fx.componentRef.setInput('initial', initial);
    fx.detectChanges();
    const to = (branch: string) => { fx.componentRef.setInput('toBranchId', branch); fx.detectChanges(); };
    return { c: fx.componentInstance, to };
  };

  it('keeps the saved crossing while its own branch loads', () => {
    const { c, to } = make({ fromDepotId: 'pune', toDepotId: 'mumbai', stops: ['nagpur'] });
    to('b2');
    expect(c.value()).toEqual({ fromDepotId: 'pune', toDepotId: 'mumbai', stops: ['nagpur'] });
  });

  it('does not keep the old branch\'s depot once the branch is changed', () => {
    const { c, to } = make({ fromDepotId: 'pune', toDepotId: 'mumbai', stops: ['satara'] },
      [depot('pune', 'b1'), depot('mumbai', 'b2'), depot('nagpur', 'b3'), depot('satara', 'b4')]);
    to('b2');
    to('b3');
    expect(c.value()).toEqual({ fromDepotId: 'pune', toDepotId: 'nagpur', stops: ['satara'] });
  });

  it('asks for another crossing point when the new end was one', () => {
    const { c, to } = make({ fromDepotId: 'pune', toDepotId: 'mumbai', stops: ['nagpur'] });
    to('b2');
    to('b3');
    expect(c.value()).toBeNull();
    expect(c.incomplete()).toBe(true);
  });
});
