import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Storage for idempotency keys, so a retried request returns the original
 * answer instead of doing the work twice.
 *
 * Kept in the same database as the requests it protects, on purpose. The claim
 * and the work it guards are then subject to the same transactional rules,
 * which an external store could not offer.
 */
export class CreateIdempotencyRecords1786233600000 implements MigrationInterface {
  name = 'CreateIdempotencyRecords1786233600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE "idempotency_status_enum" AS ENUM ('IN_PROGRESS', 'COMPLETED')
    `);

    await queryRunner.query(`
      CREATE TABLE "idempotency_records" (
        "id"                  uuid NOT NULL DEFAULT gen_random_uuid(),
        "key"                 character varying(200) NOT NULL,
        "user_id"             uuid NOT NULL,
        "endpoint"            character varying(255) NOT NULL,
        "request_fingerprint" character varying(64) NOT NULL,
        "status"              "idempotency_status_enum" NOT NULL,
        "response_body"       text,
        "created_at"          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "completed_at"        TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "pk_idempotency_records" PRIMARY KEY ("id"),
        CONSTRAINT "fk_idempotency_records_user" FOREIGN KEY ("user_id")
          REFERENCES "users" ("id") ON DELETE CASCADE,
        -- A completed record must carry both a response and a completion time,
        -- and an in progress one must carry neither. Without this a partial
        -- write could leave a record that claims to be finished with nothing
        -- to replay, and every retry would get an empty response.
        CONSTRAINT "chk_idempotency_records_completed_state" CHECK (
          ("status" = 'COMPLETED'
            AND "response_body" IS NOT NULL AND "completed_at" IS NOT NULL)
          OR
          ("status" = 'IN_PROGRESS'
            AND "response_body" IS NULL AND "completed_at" IS NULL)
        )
      )
    `);

    // The mechanism itself. Two identical requests arriving together both try
    // to insert; the database picks one, and the loser reads the winner's row
    // rather than repeating the work.
    //
    // Scoped by user because two clients choosing the same key is likely, and
    // without the scope one of them would receive the other's response.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "idx_idempotency_records_user_key"
        ON "idempotency_records" ("user_id", "key")
    `);

    // Supports the retention sweep, which deletes by age.
    await queryRunner.query(`
      CREATE INDEX "idx_idempotency_records_created"
        ON "idempotency_records" ("created_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "idempotency_records"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "idempotency_status_enum"`);
  }
}
