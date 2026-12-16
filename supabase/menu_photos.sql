-- Menu photos: public bucket "menu-photos"; only the owner can upload / replace / delete.
-- order_form_info() also returns each item's img + desc (see the migration "menu_photos").
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu-photos', 'menu-photos', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
drop policy if exists menu_photos_owner_insert on storage.objects;
drop policy if exists menu_photos_owner_update on storage.objects;
drop policy if exists menu_photos_owner_delete on storage.objects;
create policy menu_photos_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'menu-photos' and public.my_role() = 'owner');
create policy menu_photos_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'menu-photos' and public.my_role() = 'owner') with check (bucket_id = 'menu-photos' and public.my_role() = 'owner');
create policy menu_photos_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'menu-photos' and public.my_role() = 'owner');
-- owner can read menu-photos objects too (the upload API needs it)\ncreate policy menu_photos_owner_select on storage.objects for select to authenticated\n  using (bucket_id = 'menu-photos' and public.my_role() = 'owner');
