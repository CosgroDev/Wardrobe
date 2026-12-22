ALTER TABLE items ADD COLUMN fit TEXT NOT NULL DEFAULT '';
-- pending: not made yet; pressed: AI image; cutout: the real photo with its background removed; failed: neither worked
ALTER TABLE items ADD COLUMN image_kind TEXT NOT NULL DEFAULT 'pending' CHECK (image_kind IN ('pending', 'pressed', 'cutout', 'failed'));
-- What the checker thought differs from the photo, shown when an item needs a look.
ALTER TABLE items ADD COLUMN image_note TEXT NOT NULL DEFAULT '';
-- [top, left, bottom, right] of the most distinctive detail, 0-1000.
ALTER TABLE items ADD COLUMN detail_box TEXT NOT NULL DEFAULT '';
UPDATE items SET image_kind = 'pressed' WHERE clean_key IS NOT NULL;
