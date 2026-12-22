CREATE TYPE "session_channel" AS ENUM ('WEB', 'APP');

ALTER TABLE "sessions" ADD COLUMN "channel" "session_channel" NOT NULL DEFAULT 'APP';
