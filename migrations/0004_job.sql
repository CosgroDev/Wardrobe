-- The Workflow instance working on this item, so that one that dies can be noticed.
ALTER TABLE items ADD COLUMN job TEXT NOT NULL DEFAULT '';
