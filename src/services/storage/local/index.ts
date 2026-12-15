import type { IStorageRepositories } from '../interfaces';
import { localCompanyRepo } from './companyRepo';
import { localBankAccountRepo } from './bankAccountRepo';
import { localPartnerRepo } from './partnerRepo';
import { localRuleRepo } from './ruleRepo';
import { localLogRepo } from './logRepo';
import { localBackupService } from './backupService';

export const localRepositories: IStorageRepositories = {
  companyRepo: localCompanyRepo,
  bankAccountRepo: localBankAccountRepo,
  partnerRepo: localPartnerRepo,
  ruleRepo: localRuleRepo,
  logRepo: localLogRepo,
  backupService: localBackupService,
};

export {
  localCompanyRepo,
  localBankAccountRepo,
  localPartnerRepo,
  localRuleRepo,
  localLogRepo,
  localBackupService,
};
