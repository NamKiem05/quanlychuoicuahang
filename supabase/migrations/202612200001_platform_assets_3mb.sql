-- Admin image uploads (app home banners, Flash Sale banners, category icons, platform logo and
-- favicon, Theme Studio images) may now be up to 3 MiB. The app code checks the same limit.
update storage.buckets
set file_size_limit = 3145728
where id = 'platform-assets';
