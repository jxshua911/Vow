-- Podcast references are now a first-class goal resource type. Keep all
-- previously accepted values and widen the existing constraint additively.
ALTER TABLE public.goal_resources
  DROP CONSTRAINT IF EXISTS goal_resources_resource_type_check;

ALTER TABLE public.goal_resources
  ADD CONSTRAINT goal_resources_resource_type_check
  CHECK (resource_type IN ('youtube', 'instagram', 'image', 'video', 'podcast', 'link'));
