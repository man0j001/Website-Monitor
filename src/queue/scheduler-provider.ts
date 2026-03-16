// Singleton scheduler provider - set at startup based on Redis availability

export interface SchedulerInterface {
  syncSchedules(): Promise<void>;
  addSiteSchedule(siteId: string): Promise<void>;
  removeSiteSchedule(siteId: string): Promise<void>;
  triggerManualRun(siteId: string): Promise<void>;
}

let currentScheduler: SchedulerInterface | null = null;

export function setScheduler(scheduler: SchedulerInterface): void {
  currentScheduler = scheduler;
}

export function getScheduler(): SchedulerInterface {
  if (!currentScheduler) {
    throw new Error('Scheduler not initialized');
  }
  return currentScheduler;
}
