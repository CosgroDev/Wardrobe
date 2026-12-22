-- Photos are read and pressed in the background by a Workflow, so the page can be closed once they are uploaded.
ALTER TABLE items ADD COLUMN is_read INTEGER NOT NULL DEFAULT 1;
-- Which upload a photo came in, and its place in it: a label belongs to the item just before it.
ALTER TABLE items ADD COLUMN batch TEXT NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
