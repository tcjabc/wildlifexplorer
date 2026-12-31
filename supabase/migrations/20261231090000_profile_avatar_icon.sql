-- The picture an explorer chose for themselves: the name of one of the app's ink icons, or null
-- for the letter on their colour (avatar, which stays). Only the name's shape is checked, so new
-- icons need no migration; an app that doesn't know a name shows the letter.
-- The profiles policies and grants are per table, so the column is already limited to the
-- caller's family.
--
-- A device whose app is older than this column doesn't send it, and an upsert only sets the
-- columns it is sent: the merge below then sees the icon already there, and keeps it.

alter table public.profiles
  add column avatar_icon text check (avatar_icon ~ '^[a-z-]{1,32}$'); -- as AVATAR_ICON in js/cloud/merge.js

-- As in 20261107090000_profile_details.sql, with avatar_icon added to the settings.
create or replace function private.merge_profile()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.family_id is distinct from old.family_id then
    raise exception 'profiles.family_id cannot change' using errcode = 'check_violation';
  end if;
  new.created_at := old.created_at;

  if new.client_updated_at < old.client_updated_at then
    new.name := old.name;
    new.lang := old.lang;
    new.avatar := old.avatar;
    new.avatar_icon := old.avatar_icon;
    new.zhuyin := old.zhuyin;
    new.rate := old.rate;
    new.length_unit := old.length_unit;
    new.temp_unit := old.temp_unit;
    new.drop_day := old.drop_day;
    new.drop_time := old.drop_time;
    new.client_updated_at := old.client_updated_at;
  end if;

  if new.details_at is null or new.details_at < old.details_at then
    new.age := old.age;
    new.age_as_of := old.age_as_of;
    new.height_cm := old.height_cm;
    new.weight_kg := old.weight_kg;
    new.home_country := old.home_country;
    new.details_at := old.details_at;
  end if;

  if new.timeline_epoch <= old.timeline_epoch then
    new.timeline_epoch := old.timeline_epoch;
    new.timeline_start_at := old.timeline_start_at;
  end if;

  new.deleted_at := least(old.deleted_at, new.deleted_at); -- least() skips nulls
  return new;
end;
$$;
revoke all on function private.merge_profile() from public;
