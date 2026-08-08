-- up
-- A published workbook's `workbook_file_id` is the materialised definition
-- consumed by the form and exporters. Keep the author's source document —
-- including bands — in a separate immutable object so a later version can be
-- seeded without reconstructing the design from expanded rows.
ALTER TABLE template_version
  ADD COLUMN authored_document_file_id TEXT;

-- down
ALTER TABLE template_version
  DROP COLUMN authored_document_file_id;
