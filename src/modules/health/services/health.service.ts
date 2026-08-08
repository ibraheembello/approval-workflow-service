import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { HealthReport } from '../interfaces/health-report.interface';

/**
 * Reports whether the service can do useful work, not merely whether the
 * process is running. A service that cannot reach its database is up but
 * useless, and an orchestrator needs to be able to tell the difference.
 */
@Injectable()
export class HealthService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async check(): Promise<HealthReport> {
    const databaseUp = await this.isDatabaseReachable();

    return {
      status: databaseUp ? 'ok' : 'degraded',
      database: databaseUp ? 'up' : 'down',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * A trivial round trip proves the pool can hand out a live connection.
   * Failures are swallowed on purpose: the caller only needs to know whether
   * the database answered, and the driver message could leak connection
   * details into a public endpoint.
   */
  private async isDatabaseReachable(): Promise<boolean> {
    if (!this.dataSource.isInitialized) {
      return false;
    }

    try {
      await this.dataSource.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
}
