-- 0012: a coat or jacket is a piece of an outfit (Roy, 2026-12-06: "add a coat when needed"). The engine puts one
-- over the outfit on a cold or rainy day (packages/engine OUTERWEAR_C); a saved, worn or suggested outfit stores it in
-- outfit_items with slot 'outerwear'. Widening the check only: every existing row still passes, nothing is rewritten.
-- RLS is unchanged ("own outfit items", 0001).
alter table outfit_items drop constraint outfit_items_slot_check;
alter table outfit_items add constraint outfit_items_slot_check
  check (slot in ('top', 'bottom', 'shoes', 'layer', 'outerwear'));
