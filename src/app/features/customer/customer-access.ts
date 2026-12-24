import { AccessRequirement } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';

type Access = { canAccess(req: AccessRequirement): boolean };

const LIFECYCLE: AccessRequirement = {
  roles: [AppRole.COMPANY_ADMIN, AppRole.BRANCH_MANAGER], permissions: ['CUSTOMER_ACTIVATE', 'CUSTOMER_DEACTIVATE']
};

/**
 * Who may deactivate / activate a customer of this type. Customer Service's Delete right is this too: a customer is
 * withdrawn and can be brought back, never erased. Individuals only, as on the server: a business account is a portal login.
 */
export function mayChangeStatus(perms: Access, customerType: string): boolean {
  return perms.canAccess(LIFECYCLE) || (customerType === 'INDIVIDUAL'
    && perms.canAccess({ roles: [AppRole.CUSTOMER_SERVICE], permissions: ['CUSTOMER_DELETE'] }));
}
