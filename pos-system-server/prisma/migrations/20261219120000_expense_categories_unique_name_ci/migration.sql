DROP INDEX "expense_categories_organization_id_name_key";
CREATE UNIQUE INDEX "expense_categories_organization_id_name_key" ON "expense_categories"("organization_id", lower(btrim("name"))) WHERE "deleted_at" IS NULL;
