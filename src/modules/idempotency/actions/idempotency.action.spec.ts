/// <reference types="jest" />
import { Repository } from 'typeorm';
import { IdempotencyRecord } from '../entities/idempotency-record.entity';
import { IdempotencyStatus } from '../enums/idempotency-status.enum';
import { ClaimInput, IdempotencyModelAction } from './idempotency.action';

const INPUT: ClaimInput = {
  key: 'client-supplied-key-1',
  userId: 'user-1',
  endpoint: 'POST /requests/:id/decision',
  fingerprint: 'a'.repeat(64),
};

/** How the Postgres driver surfaces a unique index violation. */
function uniqueViolation(): Error {
  return Object.assign(
    new Error('duplicate key value violates unique constraint'),
    {
      driverError: { code: '23505' },
    },
  );
}

function storedRecord(
  overrides: Partial<IdempotencyRecord> = {},
): IdempotencyRecord {
  return {
    id: 'record-1',
    key: INPUT.key,
    user_id: INPUT.userId,
    endpoint: INPUT.endpoint,
    request_fingerprint: INPUT.fingerprint,
    status: IdempotencyStatus.COMPLETED,
    response_body: JSON.stringify({ statusCode: 200, message: 'Recorded.' }),
    created_at: new Date(),
    completed_at: new Date(),
    ...overrides,
  };
}

describe('IdempotencyModelAction', () => {
  let repository: {
    save: jest.Mock;
    create: jest.Mock;
    findOne: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
  let action: IdempotencyModelAction;

  beforeEach(() => {
    repository = {
      save: jest.fn(),
      create: jest.fn((values: unknown) => values),
      findOne: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    action = new IdempotencyModelAction(
      repository as unknown as Repository<IdempotencyRecord>,
    );
  });

  describe('claiming an unused key', () => {
    it('takes the claim and reports the new record', async () => {
      repository.save.mockResolvedValue({ id: 'record-1' });

      await expect(action.claim(INPUT)).resolves.toEqual({
        outcome: 'claimed',
        recordId: 'record-1',
      });
    });

    it('writes the claim as in progress with nothing to replay yet', async () => {
      repository.save.mockResolvedValue({ id: 'record-1' });

      await action.claim(INPUT);

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          key: INPUT.key,
          user_id: INPUT.userId,
          endpoint: INPUT.endpoint,
          request_fingerprint: INPUT.fingerprint,
          status: IdempotencyStatus.IN_PROGRESS,
          response_body: null,
          completed_at: null,
        }),
      );
    });
  });

  describe('claiming a key that is already taken', () => {
    beforeEach(() => {
      repository.save.mockRejectedValue(uniqueViolation());
    });

    it('replays a finished request that matches', async () => {
      repository.findOne.mockResolvedValue(storedRecord());

      await expect(action.claim(INPUT)).resolves.toEqual({
        outcome: 'replay',
        responseBody: { statusCode: 200, message: 'Recorded.' },
      });
    });

    it('reports a conflict when the body differs', async () => {
      repository.findOne.mockResolvedValue(
        storedRecord({ request_fingerprint: 'b'.repeat(64) }),
      );

      await expect(action.claim(INPUT)).resolves.toEqual({
        outcome: 'conflict',
      });
    });

    it('reports a conflict when the same key was used on another endpoint', async () => {
      repository.findOne.mockResolvedValue(
        storedRecord({ endpoint: 'POST /requests' }),
      );

      await expect(action.claim(INPUT)).resolves.toEqual({
        outcome: 'conflict',
      });
    });

    // Two identical requests at the same instant. One does the work, the other
    // is told to retry rather than being allowed to repeat it.
    it('reports the original as still running', async () => {
      repository.findOne.mockResolvedValue(
        storedRecord({
          status: IdempotencyStatus.IN_PROGRESS,
          response_body: null,
          completed_at: null,
        }),
      );

      await expect(action.claim(INPUT)).resolves.toEqual({
        outcome: 'in_progress',
      });
    });

    // Only reachable if the retention sweep removed the row between the failed
    // insert and this read. Asking the client to retry is the safe answer when
    // we cannot tell what happened.
    it('asks the client to retry when the record has vanished', async () => {
      repository.findOne.mockResolvedValue(null);

      await expect(action.claim(INPUT)).resolves.toEqual({
        outcome: 'in_progress',
      });
    });

    it('checks the fingerprint before the status', async () => {
      repository.findOne.mockResolvedValue(
        storedRecord({
          status: IdempotencyStatus.IN_PROGRESS,
          request_fingerprint: 'b'.repeat(64),
          response_body: null,
          completed_at: null,
        }),
      );

      await expect(action.claim(INPUT)).resolves.toEqual({
        outcome: 'conflict',
      });
    });

    it('returns null rather than throwing on an unreadable stored response', async () => {
      repository.findOne.mockResolvedValue(
        storedRecord({ response_body: 'not valid json {{{' }),
      );

      await expect(action.claim(INPUT)).resolves.toEqual({
        outcome: 'replay',
        responseBody: null,
      });
    });
  });

  describe('errors that are not a duplicate key', () => {
    // Swallowing these would turn a real database fault into a confusing
    // idempotency response.
    it.each([
      ['a different driver code', { driverError: { code: '23503' } }],
      ['no driver error at all', {}],
      ['a non string code', { driverError: { code: 23505 } }],
    ])('rethrows %s', async (_label, extra) => {
      repository.save.mockRejectedValue(
        Object.assign(new Error('connection terminated'), extra),
      );

      await expect(action.claim(INPUT)).rejects.toThrow(
        'connection terminated',
      );
      expect(repository.findOne).not.toHaveBeenCalled();
    });

    it('rethrows a thrown value that is not an object', async () => {
      repository.save.mockRejectedValue('something went very wrong');

      await expect(action.claim(INPUT)).rejects.toBe(
        'something went very wrong',
      );
    });
  });

  describe('completing a claim', () => {
    it('stores the serialised response and marks it finished', async () => {
      await action.complete('record-1', { statusCode: 200, message: 'Done.' });

      expect(repository.update).toHaveBeenCalledWith('record-1', {
        status: IdempotencyStatus.COMPLETED,
        response_body: JSON.stringify({ statusCode: 200, message: 'Done.' }),
        completed_at: expect.any(Date) as unknown,
      });
    });

    // The column is not nullable once completed, and the check constraint
    // would refuse a null. Serialising to the string "null" keeps it valid.
    it('stores an absent response as null rather than leaving it empty', async () => {
      await action.complete('record-1', undefined);

      const [, values] = repository.update.mock.calls[0] as [
        string,
        { response_body: string },
      ];
      expect(values.response_body).toBe('null');
    });
  });

  describe('releasing a claim', () => {
    it('removes the record so a retry can run', async () => {
      await action.release('record-1');

      expect(repository.delete).toHaveBeenCalledWith('record-1');
    });
  });

  describe('retention', () => {
    it('deletes by age and reports how many went', async () => {
      repository.delete.mockResolvedValue({ affected: 12 });
      const cutoff = new Date('2026-08-01T00:00:00.000Z');

      await expect(action.deleteOlderThan(cutoff)).resolves.toBe(12);
      expect(repository.delete).toHaveBeenCalledWith({
        created_at: expect.anything() as unknown,
      });
    });

    it('reports zero when the driver does not say how many', async () => {
      repository.delete.mockResolvedValue({ affected: null });

      await expect(action.deleteOlderThan(new Date())).resolves.toBe(0);
    });
  });
});
