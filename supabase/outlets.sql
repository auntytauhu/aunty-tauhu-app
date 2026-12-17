-- Two outlets + a note per item (migration "outlets_and_item_notes", applied).
-- kv 'delivery'.outlets = [{id:'hq',...},{id:'cm', name:'Kiosk Bake with Aidan KW07, Central Market',
--   address:'Santa Grand Classic Hotel, No 1 & 3 Lebuh Pudu, 50050 Kuala Lumpur' (Lalamove pick up), from:'1:00 PM', phone, maps}]
-- order_form_info() returns 'outlets'; submit_order() takes p.loc (checks the outlet's opening time and that the
-- Lalamove quote is for the same outlet) and items[].note (max 100 chars). delivery_quotes.loc added.
alter table public.delivery_quotes add column if not exists loc text not null default 'hq';

-- 17 Dec 2026 (migration "slot_8am_and_lead0"): time slots are 1-hour windows stored by their start
-- ("8:00 AM" = 8-9 AM). submit_order accepts 8:00 AM to 6:00 PM. kv delivery.lead = 0: Lalamove is booked
-- for the start of the window.
-- 17 Dec 2026 (migration "remove_6pm_slot"): last slot is 5:00 PM (5-6 PM).
