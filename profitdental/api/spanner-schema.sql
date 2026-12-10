-- ============================================================================
-- ProfitDental — Google Cloud Spanner schema (the practice's system of record)
-- Instance: SPANNER_INSTANCE · Database: PROFITDENTAL_SPANNER_DATABASE, else SPANNER_DATABASE
--
-- A practice is one PdPractices row and, interleaved in it, everything it has entered or made:
-- its marketing pieces, the practices near it, what patients are looking for, local events, pay
-- research, who has been contacted, the pictures its posts use, and its patient book. Every table
-- is keyed by OrgId first: tenant isolation is the primary key. The typed columns are what a
-- report filters on; the JSON column carries the complete record, so the typed columns can change
-- without a migration of the data they summarise (the same rule as the P360 platform's tables).
--
-- The patient tables hold protected health information. Run them only in a Google Cloud project
-- covered by a Business Associate Agreement, and grant the service account roles/spanner.databaseUser
-- on this database and nothing wider.
--
-- Apply:  npm run spanner:apply        (applies the statements the database is missing), or
--         gcloud spanner databases ddl update $DB --instance=$INSTANCE --ddl-file=api/spanner-schema.sql
-- ============================================================================

CREATE TABLE PdPractices (
  OrgId        STRING(64)   NOT NULL,
  Name         STRING(160),
  City         STRING(80),
  Practice     JSON         NOT NULL,   -- the whole practice profile
  Settings     JSON,                    -- the sources of the demand research, and what else is kept once per practice
  HasBook      BOOL         NOT NULL,   -- false while the practice runs on the built-in sample patients
  Rev          STRING(40)   NOT NULL,   -- changes with every write: an instance that sees another's Rev reads the practice again
  UpdatedAt    TIMESTAMP    NOT NULL OPTIONS (allow_commit_timestamp = true),
) PRIMARY KEY (OrgId);

CREATE TABLE PdPieces (
  OrgId        STRING(64)   NOT NULL,
  PieceId      STRING(64)   NOT NULL,
  Kind         STRING(16)   NOT NULL,   -- social | newsletter | video | print
  Stage        STRING(16)   NOT NULL,   -- idea | draft | ready | posted
  Title        STRING(MAX),
  Pillar       STRING(32),
  ScheduledFor DATE,
  PostedAt     TIMESTAMP,
  Piece        JSON         NOT NULL,
) PRIMARY KEY (OrgId, PieceId),
  INTERLEAVE IN PARENT PdPractices ON DELETE CASCADE;

CREATE TABLE PdCompetitors (
  OrgId        STRING(64)   NOT NULL,
  CompetitorId STRING(64)   NOT NULL,
  Name         STRING(MAX),
  Rating       FLOAT64,
  ReviewCount  INT64,
  Source       STRING(16),              -- sample | you | ai-research
  Competitor   JSON         NOT NULL,
) PRIMARY KEY (OrgId, CompetitorId),
  INTERLEAVE IN PARENT PdPractices ON DELETE CASCADE;

CREATE TABLE PdDemand (
  OrgId        STRING(64)   NOT NULL,
  Service      STRING(64)   NOT NULL,
  Interest     FLOAT64,
  TrendPct     FLOAT64,
  Source       STRING(16),
  Signal       JSON         NOT NULL,
) PRIMARY KEY (OrgId, Service),
  INTERLEAVE IN PARENT PdPractices ON DELETE CASCADE;

CREATE TABLE PdEvents (
  OrgId        STRING(64)   NOT NULL,
  EventId      STRING(64)   NOT NULL,
  Name         STRING(MAX),
  StartDate    DATE,
  EndDate      DATE,
  Status       STRING(16),
  Event        JSON         NOT NULL,
) PRIMARY KEY (OrgId, EventId),
  INTERLEAVE IN PARENT PdPractices ON DELETE CASCADE;

CREATE TABLE PdPayResearch (
  OrgId        STRING(64)   NOT NULL,
  Role         STRING(32)   NOT NULL,
  Research     JSON         NOT NULL,
) PRIMARY KEY (OrgId, Role),
  INTERLEAVE IN PARENT PdPractices ON DELETE CASCADE;

CREATE TABLE PdOutreach (
  OrgId        STRING(64)   NOT NULL,
  OutreachKey  STRING(160)  NOT NULL,   -- <opportunity>:<patient id>
  ContactedOn  DATE,
) PRIMARY KEY (OrgId, OutreachKey),
  INTERLEAVE IN PARENT PdPractices ON DELETE CASCADE;

-- the record of the practice's agents: what the dentist did with each suggestion. Rows are only ever added.
CREATE TABLE PdDecisions (
  OrgId        STRING(64)   NOT NULL,
  DecisionId   STRING(64)   NOT NULL,
  Seat         STRING(32)   NOT NULL,   -- which agent suggested it
  Action       STRING(200),             -- the suggestion it answers
  What         STRING(16)   NOT NULL,   -- approved, adjusted, skipped, done, undone, shadow, used, unused
  DecidedOn    DATE,
  Decision     JSON         NOT NULL,
) PRIMARY KEY (OrgId, DecisionId),
  INTERLEAVE IN PARENT PdPractices ON DELETE CASCADE;

CREATE TABLE PdMedia (
  OrgId        STRING(64)   NOT NULL,
  Name         STRING(128)  NOT NULL,   -- the file name under /media/
  ContentType  STRING(64)   NOT NULL,
  Data         BYTES(MAX)   NOT NULL,   -- the picture a channel fetches when a post is published
  CreatedAt    TIMESTAMP    NOT NULL OPTIONS (allow_commit_timestamp = true),
) PRIMARY KEY (OrgId, Name),
  INTERLEAVE IN PARENT PdPractices ON DELETE CASCADE;

-- the patient book (only when the practice has imported its own: the sample patients are never stored)
CREATE TABLE PdPatients (
  OrgId        STRING(64)   NOT NULL,
  PatientId    STRING(64)   NOT NULL,
  LastName     STRING(MAX),
  FirstName    STRING(MAX),
  Insured      BOOL,
  MemberPlan   BOOL,
  Patient      JSON         NOT NULL,
) PRIMARY KEY (OrgId, PatientId),
  INTERLEAVE IN PARENT PdPractices ON DELETE CASCADE;

CREATE TABLE PdVisits (
  OrgId        STRING(64)   NOT NULL,
  PatientId    STRING(64)   NOT NULL,
  VisitDate    DATE         NOT NULL,
  VisitNo      INT64        NOT NULL,   -- the visit's order among that patient's visits of the day
  Fee          FLOAT64,
  Visit        JSON         NOT NULL,
) PRIMARY KEY (OrgId, PatientId, VisitDate, VisitNo),
  INTERLEAVE IN PARENT PdPractices ON DELETE CASCADE;

CREATE TABLE PdPlans (
  OrgId        STRING(64)   NOT NULL,
  PlanId       STRING(64)   NOT NULL,
  PatientId    STRING(64)   NOT NULL,
  Code         STRING(16),
  Fee          FLOAT64,
  ProposedOn   DATE,
  Status       STRING(16),
  Plan         JSON         NOT NULL,
) PRIMARY KEY (OrgId, PlanId),
  INTERLEAVE IN PARENT PdPractices ON DELETE CASCADE;

CREATE TABLE PdAppointments (
  OrgId        STRING(64)   NOT NULL,
  PatientId    STRING(64)   NOT NULL,
  ApptDate     DATE         NOT NULL,
  ApptNo       INT64        NOT NULL,
  Type         STRING(64),
  Appointment  JSON         NOT NULL,
) PRIMARY KEY (OrgId, PatientId, ApptDate, ApptNo),
  INTERLEAVE IN PARENT PdPractices ON DELETE CASCADE;
