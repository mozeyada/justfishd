import type { Role } from '@justfishd/domain';
import {
  AppError,
  type SpeciesAdmin,
  type SpeciesAdminListResponse,
  type SpeciesListResponse,
  type SpeciesUpsertBody,
} from '@justfishd/contracts';

import type { AuditAction, AuditWriterPort } from '../ports/audit-writer.js';
import type { SpeciesRow } from '../repositories/species-repository.js';

export interface SpeciesAdminActor {
  userId: string;
  email: string;
  role: Role;
}

export interface SpeciesRepositoryPort {
  listActive(): Promise<SpeciesRow[]>;
  listAll(): Promise<SpeciesRow[]>;
  getByName(name: string): Promise<SpeciesRow | undefined>;
  getById(id: string): Promise<SpeciesRow | undefined>;
  create(input: {
    name: string;
    active: boolean;
    handlingNote: string | null;
    cookingTip: string | null;
    symbol: string | null;
  }): Promise<{ status: 'created'; row: SpeciesRow } | { status: 'name_exists' }>;
  update(
    id: string,
    input: {
      name: string;
      active: boolean;
      handlingNote: string | null;
      cookingTip: string | null;
      symbol: string | null;
    },
  ): Promise<
    { status: 'updated'; row: SpeciesRow } | { status: 'name_exists' } | { status: 'not_found' }
  >;
}

export interface SpeciesServicePort {
  listActive(): Promise<SpeciesListResponse>;
  adminList(): Promise<SpeciesAdminListResponse>;
  adminUpsert(
    actor: SpeciesAdminActor,
    speciesId: string | undefined,
    body: SpeciesUpsertBody,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SpeciesAdmin>;
}

function toSummary(row: SpeciesRow): {
  id: string;
  name: string;
  handlingNote: string | null;
  cookingTip: string | null;
} {
  return {
    id: row.id,
    name: row.name,
    handlingNote: row.handlingNote,
    cookingTip: row.cookingTip,
  };
}

function toAdmin(row: SpeciesRow): SpeciesAdmin {
  return { ...toSummary(row), active: row.active, symbol: row.symbol };
}

export class SpeciesService implements SpeciesServicePort {
  constructor(
    private readonly repository: SpeciesRepositoryPort,
    private readonly auditWriter: AuditWriterPort,
  ) {}

  async listActive(): Promise<SpeciesListResponse> {
    const rows = await this.repository.listActive();
    return { species: rows.map(toSummary) };
  }

  async adminList(): Promise<SpeciesAdminListResponse> {
    const rows = await this.repository.listAll();
    return { species: rows.map(toAdmin) };
  }

  async adminUpsert(
    actor: SpeciesAdminActor,
    speciesId: string | undefined,
    body: SpeciesUpsertBody,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SpeciesAdmin> {
    const input = {
      name: body.name,
      active: body.active,
      handlingNote: body.handlingNote,
      cookingTip: body.cookingTip,
      symbol: body.symbol,
    };

    if (speciesId === undefined) {
      // Name conflicts are validation-level denials (the founder gate audit
      // already recorded the access).
      const existing = await this.repository.getByName(body.name);
      if (existing !== undefined) {
        throw new AppError('SPECIES_EXISTS', `A species named '${body.name}' already exists`);
      }
      // A-06 / TECH-DESIGN §8: optimistic attempt entry before the write so
      // an audit-store failure aborts with no state change (fail-closed); a
      // lost create race is corrected with an `after: null` entry.
      await this.writeAudit(
        actor,
        'species_created',
        undefined,
        null,
        input,
        requestId,
        ip,
        target,
      );
      const result = await this.repository.create(input);
      if (result.status === 'name_exists') {
        await this.writeAudit(
          actor,
          'species_created',
          undefined,
          null,
          null,
          requestId,
          ip,
          target,
        );
        throw new AppError('SPECIES_EXISTS', `A species named '${body.name}' already exists`);
      }
      return toAdmin(result.row);
    }

    const current = await this.repository.getById(speciesId);
    if (current === undefined) {
      throw new AppError('NOT_FOUND', 'Species not found');
    }
    if (current.name !== body.name) {
      const existing = await this.repository.getByName(body.name);
      if (existing !== undefined) {
        throw new AppError('SPECIES_EXISTS', `A species named '${body.name}' already exists`);
      }
    }
    await this.writeAudit(
      actor,
      'species_updated',
      speciesId,
      {
        name: current.name,
        active: current.active,
        handlingNote: current.handlingNote,
        cookingTip: current.cookingTip,
        symbol: current.symbol,
      },
      input,
      requestId,
      ip,
      target,
    );
    const result = await this.repository.update(speciesId, input);
    if (result.status === 'name_exists' || result.status === 'not_found') {
      // A-06: correct the optimistic entry — the change did not happen.
      await this.writeAudit(
        actor,
        'species_updated',
        speciesId,
        {
          name: current.name,
          active: current.active,
          handlingNote: current.handlingNote,
          cookingTip: current.cookingTip,
          symbol: current.symbol,
        },
        null,
        requestId,
        ip,
        target,
      );
      if (result.status === 'name_exists') {
        throw new AppError('SPECIES_EXISTS', `A species named '${body.name}' already exists`);
      }
      throw new AppError('NOT_FOUND', 'Species not found');
    }
    return toAdmin(result.row);
  }

  private async writeAudit(
    actor: SpeciesAdminActor,
    action: AuditAction,
    speciesId: string | undefined,
    before: object | null,
    after: object | null,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<void> {
    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action,
      target,
      entityType: 'species',
      entityId: speciesId === undefined ? null : speciesId,
      before,
      after,
      requestId,
      ip,
      at: new Date(),
    });
  }
}
