-- What is being sold, taken from the same screenshots as the chart. Both are empty when they do not show it.
ALTER TABLE checks ADD COLUMN colour TEXT NOT NULL DEFAULT '';
-- Where the picture of the item itself is stored, cropped out of a screenshot.
ALTER TABLE checks ADD COLUMN picture TEXT NOT NULL DEFAULT '';
