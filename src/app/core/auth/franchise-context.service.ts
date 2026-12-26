import { Injectable, effect, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { ApiService } from '../services/api.service';
import { AppRole } from '../models/role.model';
import { AuthService } from './auth.service';

/**
 * Does the signed-in user run a franchise branch? Only then the sidebar offers "My PIN Codes". Asked from the server for a
 * branch or hub manager; false for everyone else, and when it cannot be read.
 */
@Injectable({ providedIn: 'root' })
export class FranchiseContextService {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);

  readonly isFranchise = signal(false);

  constructor() {
    effect((onCleanup) => {
      const user = this.auth.user();
      const manager = this.auth.roles().some((r) => r === AppRole.BRANCH_MANAGER || r === AppRole.HUB_MANAGER);
      this.isFranchise.set(false);
      if (!user || !manager) return;
      const asked: Subscription = this.api.get<{ franchise: boolean }>('/franchise-areas/mine').subscribe({
        next: (r) => this.isFranchise.set(!!r?.franchise),
        error: () => this.isFranchise.set(false)
      });
      onCleanup(() => asked.unsubscribe());
    });
  }
}
