-- 0013: a garment can be the same piece in another colour as an existing one (Roy, 2026-12-13: "I own it in another
-- colour, add it without photographing it"). item_duplicate (MCP) and item-variant (app) create such an item with
-- variant_of = the source's id.
-- The link is informational only: nothing reads it to decide outfits. `on delete set null`, because the source
-- going away (never today: items are archived, not deleted) must not take its variants with it. Archiving the source
-- is an update of its status and does not touch this column or the variants at all.
-- RLS is unchanged: a variant is an ordinary row of its own user ("own items", 0001), and the tools set variant_of only
-- to an item they loaded with the same user_id filter.
alter table items add column variant_of uuid null references items(id) on delete set null;

-- Partial: almost every item has no source, and the only query is "the variants of this item" on the item screen.
create index items_variant_of_idx on items (variant_of) where variant_of is not null;
