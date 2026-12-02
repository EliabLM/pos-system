-- CC-POS-47 (#89): the OWNER assigns the store when inviting an administrator,
-- so the member is never left without one (the turn, #77, opens in a register
-- of the administrator's store). The store travels with the invitation and is
-- copied to memberships.default_store_id when the invitation is accepted.
--
-- NULL is allowed for invitations created before this change: they still list
-- and can be accepted, but the member shows up as "sin tienda" in Usuarios.

ALTER TABLE "invitations" ADD COLUMN "store_id" UUID;
ALTER TABLE "invitations"
  ADD CONSTRAINT "invitations_store_id_fkey" FOREIGN KEY ("store_id")
  REFERENCES "stores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "invitations_store_id_idx" ON "invitations"("store_id");
