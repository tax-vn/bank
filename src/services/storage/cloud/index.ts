import type { IStorageRepositories } from '../interfaces';
import { cloudCompanyRepo } from './companyRepo';
import { cloudBankAccountRepo } from './bankAccountRepo';
import { cloudPartnerRepo } from './partnerRepo';
import { cloudRuleRepo } from './ruleRepo';
import { cloudLogRepo } from './logRepo';
import { cloudBackupService } from './backupService';

export const cloudRepositories: IStorageRepositories = {
  companyRepo: cloudCompanyRepo,
  bankAccountRepo: cloudBankAccountRepo,
  partnerRepo: cloudPartnerRepo,
  ruleRepo: cloudRuleRepo,
  logRepo: cloudLogRepo,
  backupService: cloudBackupService,
};

export {
  cloudCompanyRepo,
  cloudBankAccountRepo,
  cloudPartnerRepo,
  cloudRuleRepo,
  cloudLogRepo,
  cloudBackupService,
};
export * from './firebaseStatsService';

