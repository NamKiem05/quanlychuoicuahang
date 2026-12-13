-- "Quán gần bạn" (find nearby stores) was only used by the old FoodDiscovery
-- home screen, which no page renders. The function was never called on prod
-- and was the last remaining PostGIS distance query exposed to anon users.
drop function if exists public.find_nearby_stores(double precision, double precision);
