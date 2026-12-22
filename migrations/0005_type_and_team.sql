-- Names are built from these plus brand and colour. The category follows from the type.
ALTER TABLE items ADD COLUMN type TEXT NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN team TEXT NOT NULL DEFAULT '';
