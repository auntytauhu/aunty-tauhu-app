-- Two outlets + a note per item (migration "outlets_and_item_notes", applied).
-- kv 'delivery'.outlets = [{id:'hq',...},{id:'cm', name:'Kiosk Bake with Aidan KW07, Central Market',
--   address:'Santa Grand Classic Hotel, No 1 & 3 Lebuh Pudu, 50050 Kuala Lumpur' (Lalamove pick up), from:'1:00 PM', phone, maps}]
-- order_form_info() returns 'outlets'; submit_order() takes p.loc (checks the outlet's opening time and that the
-- Lalamove quote is for the same outlet) and items[].note (max 100 chars). delivery_quotes.loc added.
alter table public.delivery_quotes add column if not exists loc text not null default 'hq';
