import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Initial schema: users, requests, and the append only activity history.
 *
 * The constraints here are not decoration. Each one holds an invariant that the
 * application also enforces, so the rule survives a bug in the service, a
 * migration run by hand, or anything else that writes to this database without
 * going through the API.
 */
export class CreateInitialSchema1786147200000 implements MigrationInterface {
  name = 'CreateInitialSchema1786147200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Enum types are shared between tables where the meaning is the same, so
    // a status written into the history is literally the same type as a status
    // held on the request.
    await queryRunner.query(`
      CREATE TYPE "department_enum" AS ENUM (
        'FINANCE', 'OPERATIONS', 'TECHNOLOGY', 'HUMAN_RESOURCES', 'LEGAL'
      )
    `);

    await queryRunner.query(`
      CREATE TYPE "user_role_enum" AS ENUM ('REQUESTER', 'REVIEWER', 'ADMIN')
    `);

    await queryRunner.query(`
      CREATE TYPE "request_status_enum" AS ENUM (
        'SUBMITTED', 'RETURNED', 'APPROVED', 'REJECTED'
      )
    `);

    await queryRunner.query(`
      CREATE TYPE "request_activity_type_enum" AS ENUM (
        'SUBMITTED', 'COMMENTED', 'APPROVED', 'REJECTED', 'RETURNED', 'RESUBMITTED'
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "users" (
        "id"            uuid NOT NULL DEFAULT gen_random_uuid(),
        "created_at"    TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at"    TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "email"         character varying(255) NOT NULL,
        "full_name"     character varying(120) NOT NULL,
        "password_hash" character varying(255) NOT NULL,
        "role"          "user_role_enum" NOT NULL,
        "department"    "department_enum" NOT NULL,
        "is_active"     boolean NOT NULL DEFAULT true,
        CONSTRAINT "pk_users" PRIMARY KEY ("id"),
        -- Addresses are normalised to lower case before they are stored. This
        -- keeps that promise true even for a row inserted outside the service,
        -- which is what makes the unique index a real uniqueness guarantee
        -- rather than a case sensitive near miss.
        CONSTRAINT "chk_users_email_lowercase" CHECK ("email" = lower("email"))
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "idx_users_email" ON "users" ("email")
    `);

    await queryRunner.query(`
      CREATE TABLE "requests" (
        "id"           uuid NOT NULL DEFAULT gen_random_uuid(),
        "created_at"   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at"   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "title"        character varying(200) NOT NULL,
        "description"  text NOT NULL,
        "department"   "department_enum" NOT NULL,
        "amount"       numeric(14,2),
        "status"       "request_status_enum" NOT NULL DEFAULT 'SUBMITTED',
        "requester_id" uuid NOT NULL,
        "version"      integer NOT NULL DEFAULT 1,
        "decided_at"   TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "pk_requests" PRIMARY KEY ("id"),
        CONSTRAINT "fk_requests_requester" FOREIGN KEY ("requester_id")
          REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_requests_amount_non_negative"
          CHECK ("amount" IS NULL OR "amount" >= 0),
        CONSTRAINT "chk_requests_version_positive" CHECK ("version" >= 1),
        -- A decided request has a decision time and an open one does not.
        -- Without this, a partial write could leave a request that claims to
        -- be approved with no record of when, which is exactly the kind of gap
        -- an auditor asks about.
        CONSTRAINT "chk_requests_decided_at_matches_status" CHECK (
          ("status" IN ('APPROVED', 'REJECTED') AND "decided_at" IS NOT NULL)
          OR
          ("status" IN ('SUBMITTED', 'RETURNED') AND "decided_at" IS NULL)
        )
      )
    `);

    // The reviewer queue: open requests for one department, newest first.
    // The single hottest query in the service.
    //
    // Written ascending on purpose. Postgres scans an index backwards just as
    // cheaply, so a DESC index would buy nothing and would differ from the
    // entity definition for no reason.
    await queryRunner.query(`
      CREATE INDEX "idx_requests_department_status_created"
        ON "requests" ("department", "status", "created_at")
    `);

    // A requester listing their own requests, newest first.
    await queryRunner.query(`
      CREATE INDEX "idx_requests_requester_created"
        ON "requests" ("requester_id", "created_at")
    `);

    await queryRunner.query(`
      CREATE TABLE "request_activities" (
        "id"          uuid NOT NULL DEFAULT gen_random_uuid(),
        "request_id"  uuid NOT NULL,
        "actor_id"    uuid NOT NULL,
        "type"        "request_activity_type_enum" NOT NULL,
        "from_status" "request_status_enum",
        "to_status"   "request_status_enum",
        "note"        text,
        "created_at"  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "pk_request_activities" PRIMARY KEY ("id"),
        CONSTRAINT "fk_request_activities_request" FOREIGN KEY ("request_id")
          REFERENCES "requests" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_request_activities_actor" FOREIGN KEY ("actor_id")
          REFERENCES "users" ("id") ON DELETE RESTRICT,
        -- A comment records that something was said without moving the
        -- request. Everything else must record where the request landed, so
        -- the history can be read without replaying it from the beginning.
        CONSTRAINT "chk_request_activities_transition_matches_type" CHECK (
          ("type" = 'COMMENTED'
            AND "from_status" IS NULL AND "to_status" IS NULL)
          OR
          ("type" <> 'COMMENTED' AND "to_status" IS NOT NULL)
        )
      )
    `);

    // Reading one request's history, newest first. The only query this table
    // ever answers.
    await queryRunner.query(`
      CREATE INDEX "idx_request_activities_request_created"
        ON "request_activities" ("request_id", "created_at")
    `);

    // The append only guarantee.
    //
    // Enforced in the database rather than in the service, so it holds against
    // any writer: a bug in this application, a migration run by hand, or
    // someone at a psql prompt. An audit trail that only one code path
    // protects is not an audit trail.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION prevent_request_activity_mutation()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION
          'request_activities is append only: % is not permitted', TG_OP
          USING ERRCODE = 'restrict_violation';
      END;
      $$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`
      CREATE TRIGGER "trg_request_activities_append_only"
        BEFORE UPDATE OR DELETE ON "request_activities"
        FOR EACH ROW EXECUTE FUNCTION prevent_request_activity_mutation()
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS "trg_request_activities_append_only"
        ON "request_activities"
    `);
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS prevent_request_activity_mutation()`,
    );

    await queryRunner.query(`DROP TABLE IF EXISTS "request_activities"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "requests"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "users"`);

    await queryRunner.query(`DROP TYPE IF EXISTS "request_activity_type_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "request_status_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "user_role_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "department_enum"`);
  }
}
