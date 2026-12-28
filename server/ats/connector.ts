import type { AtsConnectorConfig, Candidate, Job } from '../../shared/types.ts';

export interface ATSSyncResult {
  ok: boolean;
  provider: AtsConnectorConfig['provider'];
  message: string;
  jobsCount: number;
  candidatesCount: number;
  syncedAt: string;
}

/**
 * Typed ATS Connector interface so enterprise backends (Greenhouse, Lever,
 * Workday, Zoho Recruit) can be swapped behind one uniform service layer.
 */
export interface ATSConnector {
  readonly provider: AtsConnectorConfig['provider'];
  testConnection(): Promise<{ ok: boolean; message: string; checkedAt: string }>;
  syncJobs(jobs: Job[]): Promise<ATSSyncResult>;
  pushCandidate(candidate: Candidate, externalJobId?: string): Promise<{ ok: boolean; externalId: string; message: string }>;
  getSyncStatus(): Promise<{ lastSyncAt?: string; status: AtsConnectorConfig['status'] }>;
}

/**
 * Reference implementation simulating a webhook-based external ATS adapter
 * behind the production connector interface.
 */
export class ReferenceWebhookATSConnector implements ATSConnector {
  readonly provider: AtsConnectorConfig['provider'];
  private config: AtsConnectorConfig;

  constructor(config: AtsConnectorConfig) {
    this.provider = config.provider;
    this.config = config;
  }

  async testConnection(): Promise<{ ok: boolean; message: string; checkedAt: string }> {
    const isValidUrl = this.config.endpointUrl.startsWith('https://');
    if (!isValidUrl) {
      return {
        ok: false,
        message: 'Connector endpoint must use HTTPS.',
        checkedAt: new Date().toISOString(),
      };
    }
    return {
      ok: true,
      message: `Reference adapter handshake succeeded for ${this.config.displayName} (sandbox mode).`,
      checkedAt: new Date().toISOString(),
    };
  }

  async syncJobs(jobs: Job[]): Promise<ATSSyncResult> {
    const activeCount = jobs.filter((j) => j.status === 'active').length;
    const syncedAt = new Date().toISOString();
    this.config.lastSyncAt = syncedAt;
    this.config.jobsSynced = activeCount;
    return {
      ok: true,
      provider: this.provider,
      message: `Synced ${activeCount} active job requisition(s) via ${this.config.displayName} adapter.`,
      jobsCount: activeCount,
      candidatesCount: this.config.candidatesSynced,
      syncedAt,
    };
  }

  async pushCandidate(
    candidate: Candidate,
    externalJobId?: string
  ): Promise<{ ok: boolean; externalId: string; message: string }> {
    if (!candidate.consent.dataProcessing) {
      return {
        ok: false,
        externalId: '',
        message: 'Cannot export candidate without active data-processing consent.',
      };
    }
    const externalId = `ats_${this.provider}_${candidate.id.slice(-6)}`;
    this.config.candidatesSynced += 1;
    return {
      ok: true,
      externalId,
      message: `Candidate record queued for ${this.config.displayName}${externalJobId ? ` (job ${externalJobId})` : ''}.`,
    };
  }

  async getSyncStatus(): Promise<{ lastSyncAt?: string; status: AtsConnectorConfig['status'] }> {
    return {
      lastSyncAt: this.config.lastSyncAt,
      status: this.config.status,
    };
  }
}

export function createATSConnector(config: AtsConnectorConfig): ATSConnector {
  return new ReferenceWebhookATSConnector(config);
}
