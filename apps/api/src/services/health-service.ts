export interface HealthRepositoryPort {
  ping(): Promise<boolean>;
}

export interface HealthServicePort {
  isDatabaseReady(): Promise<boolean>;
}

export class HealthService implements HealthServicePort {
  constructor(private readonly healthRepository: HealthRepositoryPort) {}

  async isDatabaseReady(): Promise<boolean> {
    return this.healthRepository.ping();
  }
}
